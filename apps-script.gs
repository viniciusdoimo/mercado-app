/**
 * Mercado App — backend via Google Apps Script (v2)
 *
 * Estrutura de abas (gerenciadas por este script):
 *   • Inbox      — itens pendentes compartilhados (qualquer um adiciona)
 *   • Listas     — listas salvas em andamento (max 5)
 *   • Histórico  — compras finalizadas
 *
 * Endpoints:
 *   GET  ?action=ping&token=...                          → healthcheck
 *   GET  ?action=loadAll&token=...                       → tudo de uma vez
 *   GET  ?action=loadInbox&token=...                     → só Inbox
 *   GET  ?action=loadListas&token=...                    → só listas ativas
 *   GET  ?action=loadHistorico&token=...                 → só histórico
 *
 *   POST {action: "setup", token}                        → cria/atualiza abas
 *   POST {action: "addInboxItem", item: {...}, token}    → adiciona item
 *   POST {action: "addInboxItems", items: [...], token}  → adiciona vários (usado no finalizarLista)
 *   POST {action: "updateInboxItem", id, changes, token}
 *   POST {action: "removeInboxItems", ids, token}
 *
 *   POST {action: "saveLista", lista: {...}, token}      → upsert; cria id se faltar
 *   POST {action: "deleteLista", id, token}              → remove lista
 *   POST {action: "finalizarLista", id, dados, token}    → move pra Histórico + ajusta Inbox
 *
 *   GET  ?action=loadItens&token=...                     → aba Itens (lista mestra)
 *   POST {action: "salvarItem", original, item, token}   → cria ou edita item
 *   POST {action: "excluirItem", nome, excluido, token}  → marca/desmarca "Excluído"
 *
 * Limite: max 5 listas ativas (saveLista rejeita se ultrapassar).
 */

const TOKEN = "mlist-x9k2-2026";

const SHEET_INBOX = "Inbox";
const SHEET_LISTAS = "Listas";
const SHEET_HISTORICO = "Histórico";

const INBOX_HEADERS = ["id", "timestamp", "item", "qty", "corte", "adicionado_por", "tags", "observacao", "veio_de_lista"];
const LISTAS_HEADERS = ["id", "nome", "tipo", "autor", "estado_json", "criada_em", "atualizada_em"];
const HISTORICO_HEADERS = ["timestamp_fim", "autor", "tipo", "nome", "duracao_min", "qtd_comprados", "qtd_devolvidos_inbox", "qtd_nao_encontrados", "cardapio", "resumo_json"];

const MAX_LISTAS_ATIVAS = 5;

// ============================================================
// HTTP ENTRYPOINTS
// ============================================================
function doGet(e) {
  const params = (e && e.parameter) || {};
  if (params.token !== TOKEN) return jsonOut({ error: "invalid_token" });
  try {
    switch (params.action) {
      case "ping":          return jsonOut({ ok: true, version: "2.14" });
      case "loadItens":     return jsonOut({ itens: getItens() });
      case "historicoPreco": return jsonOut({ compras: getHistoricoPreco(params.nome, params.variacao, params.padrao) });
      case "loadAll":       return jsonOut({ inbox: getInbox(), listas: getListas(), historico: getHistorico() });
      case "loadInbox":     return jsonOut({ inbox: getInbox() });
      case "loadListas":    return jsonOut({ listas: getListas() });
      case "loadHistorico": return jsonOut({ historico: getHistorico() });
      default:              return jsonOut({ error: "unknown_action", action: params.action });
    }
  } catch (err) {
    return jsonOut({ error: err.message });
  }
}

function doPost(e) {
  let data;
  try { data = JSON.parse(e.postData.contents); }
  catch (err) { return jsonOut({ error: "invalid_json" }); }
  if (data.token !== TOKEN) return jsonOut({ error: "invalid_token" });
  // Senha de escrita: fica nas Propriedades do script, nunca no código público.
  // Enquanto a propriedade SENHA_ESCRITA não existir, gravar continua liberado.
  const senha = PropertiesService.getScriptProperties().getProperty("SENHA_ESCRITA");
  if (senha && data.senha !== senha) return jsonOut({ error: "senha_invalida" });
  try {
    switch (data.action) {
      case "setup":            return jsonOut(setupSheets());
      case "addInboxItem":     return jsonOut(addInboxItem(data.item));
      case "addInboxItems":    return jsonOut(addInboxItems(data.items));
      case "updateInboxItem":  return jsonOut(updateInboxItem(data.id, data.changes));
      case "removeInboxItems": return jsonOut(removeInboxItems(data.ids));
      case "saveLista":        return jsonOut(saveLista(data.lista));
      case "deleteLista":      return jsonOut(deleteLista(data.id));
      case "salvarItem":       return jsonOut(comTrava(() => salvarItem(data.original, data.item)));
      case "excluirItem":      return jsonOut(comTrava(() => excluirItem(data.nome, data.excluido)));
      case "registrarPrecos":  return jsonOut(comTrava(() => registrarPrecos(data.compras)));
      case "aplicarOfertas":   return jsonOut(comTrava(() => aplicarOfertas(data.id, data.itens, data.origem)));
      case "finalizarLista":   return jsonOut(finalizarLista(data.id, data.dados));
      default:                 return jsonOut({ error: "unknown_action", action: data.action });
    }
  } catch (err) {
    return jsonOut({ error: err.message });
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ============================================================
// SETUP
// ============================================================
function setup() { return setupSheets(); }

function setupSheets() {
  const ss = SpreadsheetApp.getActive();
  ensureSheet(ss, SHEET_INBOX, INBOX_HEADERS);
  ensureSheet(ss, SHEET_LISTAS, LISTAS_HEADERS);
  ensureSheet(ss, SHEET_HISTORICO, HISTORICO_HEADERS);
  // Migração: se ainda existe aba antiga "Sessões", renomeia ou avisa
  const sessoes = ss.getSheetByName("Sessões");
  if (sessoes && ss.getSheetByName(SHEET_LISTAS) !== sessoes) {
    // Mantém aba Sessões mas sinaliza que tá deprecated. Não apaga pra não perder dados sem querer.
    sessoes.getRange("A1").setNote("Aba deprecada — substituída por 'Listas' na v2 do app");
  }
  return { ok: true, message: "Abas Inbox, Listas e Histórico OK" };
}

function ensureSheet(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.getRange(1, 1, 1, headers.length).setFontWeight("bold").setBackground("#2E5C8A").setFontColor("#FFFFFF");
    sh.setFrozenRows(1);
    sh.autoResizeColumns(1, headers.length);
  } else {
    // Garante headers (caso versão antiga tenha menos colunas)
    const currentHeaders = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    if (currentHeaders.length < headers.length) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
      sh.getRange(1, 1, 1, headers.length).setFontWeight("bold").setBackground("#2E5C8A").setFontColor("#FFFFFF");
    }
  }
  return sh;
}

// ============================================================
// INBOX
// ============================================================
function getInbox() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_INBOX);
  if (!sh) return [];
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  const data = sh.getRange(2, 1, lastRow - 1, INBOX_HEADERS.length).getValues();
  return data
    .filter(row => row[2])
    .map(row => ({
      id: row[0],
      timestamp: toIso(row[1]),
      item: row[2],
      qty: row[3] || 1,
      corte: row[4] || "",
      adicionado_por: row[5] || "",
      tags: row[6] ? String(row[6]).split(",").map(t => t.trim()).filter(Boolean) : [],
      observacao: row[7] || "",
      veio_de_lista: row[8] || ""
    }));
}

function addInboxItem(item) {
  if (!item || !item.item) return { error: "item_required" };
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_INBOX) || ensureSheet(SpreadsheetApp.getActive(), SHEET_INBOX, INBOX_HEADERS);
  const id = Utilities.getUuid();
  const timestamp = new Date();
  sh.appendRow([
    id,
    timestamp,
    item.item,
    item.qty || 1,
    item.corte || "",
    item.adicionado_por || "",
    Array.isArray(item.tags) ? item.tags.join(",") : (item.tags || ""),
    item.observacao || "",
    item.veio_de_lista || ""
  ]);
  return { ok: true, id: id, timestamp: timestamp.toISOString() };
}

function addInboxItems(items) {
  if (!items || !items.length) return { ok: true, added: 0 };
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_INBOX) || ensureSheet(SpreadsheetApp.getActive(), SHEET_INBOX, INBOX_HEADERS);
  const rows = items.map(item => {
    const id = Utilities.getUuid();
    return [
      id,
      new Date(),
      item.item,
      item.qty || 1,
      item.corte || "",
      item.adicionado_por || "",
      Array.isArray(item.tags) ? item.tags.join(",") : (item.tags || ""),
      item.observacao || "",
      item.veio_de_lista || ""
    ];
  });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, INBOX_HEADERS.length).setValues(rows);
  return { ok: true, added: rows.length };
}

function updateInboxItem(id, changes) {
  if (!id) return { error: "id_required" };
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_INBOX);
  if (!sh) return { error: "no_sheet" };
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return { error: "not_found" };
  const ids = sh.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (ids[i][0] === id) {
      const rowNum = i + 2;
      const colMap = { item: 3, qty: 4, corte: 5, adicionado_por: 6, tags: 7, observacao: 8, veio_de_lista: 9 };
      Object.keys(changes).forEach(k => {
        if (k in colMap) {
          let val = changes[k];
          if (k === "tags" && Array.isArray(val)) val = val.join(",");
          sh.getRange(rowNum, colMap[k]).setValue(val);
        }
      });
      return { ok: true };
    }
  }
  return { error: "not_found" };
}

function removeInboxItems(ids) {
  if (!ids || !ids.length) return { ok: true, removed: 0 };
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_INBOX);
  if (!sh) return { ok: true, removed: 0 };
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return { ok: true, removed: 0 };
  const idsAtuais = sh.getRange(2, 1, lastRow - 1, 1).getValues();
  const idsSet = new Set(ids);
  const rowsToRemove = [];
  for (let i = 0; i < idsAtuais.length; i++) {
    if (idsSet.has(idsAtuais[i][0])) rowsToRemove.push(i + 2);
  }
  rowsToRemove.sort((a, b) => b - a);
  rowsToRemove.forEach(row => sh.deleteRow(row));
  return { ok: true, removed: rowsToRemove.length };
}

// ============================================================
// LISTAS (até 5 ativas)
// ============================================================
function getListas() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_LISTAS);
  if (!sh) return [];
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  const data = sh.getRange(2, 1, lastRow - 1, LISTAS_HEADERS.length).getValues();
  return data.filter(row => row[0]).map(row => ({
    id: row[0],
    nome: row[1] || "",
    tipo: row[2] || "",
    autor: row[3] || "",
    estado: row[4] ? safeParse(row[4]) : null,
    criada_em: toIso(row[5]),
    atualizada_em: toIso(row[6])
  }));
}

function saveLista(lista) {
  if (!lista) return { error: "lista_required" };
  // Serializa as escritas. Sem isso, dois saves simultâneos liam o mesmo
  // `lastRow` e podiam gravar linha duplicada mesmo com o id do cliente certo.
  const trava = LockService.getScriptLock();
  try { trava.waitLock(20000); } catch (e) { return { error: "ocupado_tente_de_novo" }; }
  try {
    return _saveListaInterno(lista);
  } finally {
    trava.releaseLock();
  }
}

function _saveListaInterno(lista) {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName(SHEET_LISTAS) || ensureSheet(ss, SHEET_LISTAS, LISTAS_HEADERS);
  const lastRow = sh.getLastRow();
  const now = new Date();
  const estadoJson = JSON.stringify(lista.estado || {});

  // Atualiza se id já existe.
  // UMA escrita em bloco no lugar de 5 setValue separados: cada chamada ao
  // serviço de Planilhas é um round-trip, e era isso que fazia o save levar
  // 7-30s e às vezes estourar o timeout do app (v2.4.1).
  if (lista.id && lastRow >= 2) {
    const ids = sh.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (ids[i][0] === lista.id) {
        const rowNum = i + 2;
        sh.getRange(rowNum, 2, 1, 3).setValues([[lista.nome || "", lista.tipo || "", lista.autor || ""]]);
        sh.getRange(rowNum, 5).setValue(estadoJson);
        sh.getRange(rowNum, 7).setValue(now);
        SpreadsheetApp.flush();
        return { ok: true, updated: true, id: lista.id };
      }
    }
  }

  // Nova lista — verifica limite
  const ativasCount = lastRow >= 2 ? sh.getRange(2, 1, lastRow - 1, 1).getValues().filter(r => r[0]).length : 0;
  if (ativasCount >= MAX_LISTAS_ATIVAS) {
    return { error: "limite_atingido", limite: MAX_LISTAS_ATIVAS };
  }
  // Respeita o id que o app mandou. É o que torna o save idempotente: se o
  // cliente reenviar o mesmo POST depois de um timeout, ele cai no ramo de
  // UPDATE acima em vez de criar outra linha. (v2.4.0 — o app criou 5 listas
  // idênticas em 2 minutos porque só o backend sabia gerar id.)
  const id = lista.id || Utilities.getUuid();
  sh.appendRow([
    id,
    lista.nome || "",
    lista.tipo || "",
    lista.autor || "",
    estadoJson,
    now,
    now
  ]);
  return { ok: true, created: true, id: id };
}

function deleteLista(id) {
  if (!id) return { error: "id_required" };
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_LISTAS);
  if (!sh) return { ok: true, removed: 0 };
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return { ok: true, removed: 0 };
  const ids = sh.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (ids[i][0] === id) {
      sh.deleteRow(i + 2);
      return { ok: true, removed: 1 };
    }
  }
  return { ok: true, removed: 0 };
}

// ============================================================
// FINALIZAR LISTA
//   - Move pra Histórico
//   - Remove ids_comprados da Inbox
//   - Adiciona itens_pendentes_pra_inbox de volta na Inbox
//   - Remove a lista da aba Listas
// ============================================================
function finalizarLista(id, dados) {
  if (!id || !dados) return { error: "id_e_dados_required" };
  const ss = SpreadsheetApp.getActive();

  // 1. Grava no Histórico
  const shHist = ss.getSheetByName(SHEET_HISTORICO) || ensureSheet(ss, SHEET_HISTORICO, HISTORICO_HEADERS);
  shHist.appendRow([
    new Date(),
    dados.autor || "",
    dados.tipo || "",
    dados.nome || "",
    dados.duracao_min || 0,
    dados.qtd_comprados || 0,
    dados.qtd_devolvidos_inbox || 0,
    dados.qtd_nao_encontrados || 0,
    Array.isArray(dados.cardapio) ? dados.cardapio.join(", ") : (dados.cardapio || ""),
    JSON.stringify(dados.resumo || {})
  ]);

  // 1.5 Mantém só os 3 últimos no Histórico (decisão do usuário)
  manterUltimos(shHist, 3);

  // 2. Remove ids comprados da Inbox
  if (dados.ids_comprados && dados.ids_comprados.length) {
    removeInboxItems(dados.ids_comprados);
  }

  // 3. Adiciona itens pendentes/não-encontrados de volta na Inbox
  if (dados.itens_pra_inbox && dados.itens_pra_inbox.length) {
    addInboxItems(dados.itens_pra_inbox);
  }

  // 4. Remove a lista da aba Listas
  deleteLista(id);

  return { ok: true };
}

function manterUltimos(sh, n) {
  const lastRow = sh.getLastRow();
  if (lastRow <= n + 1) return; // 1 (header) + n
  // Apaga as linhas mais antigas (2 a lastRow - n)
  const linhasParaApagar = lastRow - 1 - n;
  sh.deleteRows(2, linhasParaApagar);
}

// ============================================================
// HISTÓRICO (leitura)
// ============================================================
function getHistorico() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_HISTORICO);
  if (!sh) return [];
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  const data = sh.getRange(2, 1, lastRow - 1, HISTORICO_HEADERS.length).getValues();
  return data.filter(row => row[1]).map(row => ({
    timestamp_fim: toIso(row[0]),
    autor: row[1],
    tipo: row[2],
    nome: row[3] || "",
    duracao_min: row[4] || 0,
    qtd_comprados: row[5] || 0,
    qtd_devolvidos_inbox: row[6] || 0,
    qtd_nao_encontrados: row[7] || 0,
    cardapio: row[8] || "",
    resumo: row[9] ? safeParse(row[9]) : null
  }));
}

// ============================================================
// LISTA MESTRA (aba Itens) — colunas achadas pelo nome do cabeçalho
// ============================================================
const SHEET_ITENS = "Itens";
const CAMPOS_ITEM = ["Nome do Item", "Local em Casa", "Setor no Mercado", "Cortes", "tags", "Peso Médio g", "Unidade Venda", "Variações", "Preço Variações", "Preço Médio", "Unidade Preço", "Preço Cortes"];

function comTrava(fn) {
  const trava = LockService.getScriptLock();
  try { trava.waitLock(20000); } catch (e) { return { error: "ocupado_tente_de_novo" }; }
  try { return fn(); } finally { trava.releaseLock(); }
}

function abaItens() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_ITENS);
  if (!sh) throw new Error("sem_aba_itens");
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(h => h.trim());
  return { sh: sh, headers: headers };
}

function coluna(aba, nome) {
  let i = aba.headers.findIndex(h => h.toLowerCase() === nome.toLowerCase());
  if (i < 0) {
    i = aba.headers.length;
    aba.headers.push(nome);
    aba.sh.getRange(1, i + 1).setValue(nome);
  }
  return i + 1;
}

function linhaDoItem(aba, nome) {
  const last = aba.sh.getLastRow();
  if (last < 2) return 0;
  const nomes = aba.sh.getRange(2, coluna(aba, "Nome do Item"), last - 1, 1).getDisplayValues();
  const alvo = String(nome).trim().toLowerCase();
  const i = nomes.findIndex(r => r[0].trim().toLowerCase() === alvo);
  return i < 0 ? 0 : i + 2;
}

function getItens() {
  const aba = abaItens();
  const last = aba.sh.getLastRow();
  if (last < 2) return [];
  return aba.sh.getRange(2, 1, last - 1, aba.headers.length).getDisplayValues().map(row => {
    const obj = {};
    aba.headers.forEach((h, i) => { obj[h] = row[i].trim(); });
    return obj;
  }).filter(o => o["Nome do Item"]);
}

function salvarItem(original, item) {
  if (!item || !String(item["Nome do Item"] || "").trim()) return { error: "item_required" };
  const aba = abaItens();
  const nome = String(item["Nome do Item"]).trim();
  let linha = original ? linhaDoItem(aba, original) : 0;
  if (original && !linha) return { error: "item_nao_encontrado" };
  const outra = linhaDoItem(aba, nome);
  if (outra && outra !== linha) return { error: "ja_existe" };
  if (!linha) linha = aba.sh.getLastRow() + 1;
  CAMPOS_ITEM.forEach(c => {
    if (c in item) aba.sh.getRange(linha, coluna(aba, c)).setValue(String(item[c]));
  });
  if (original && item.fixarVariacao) fixarVariacaoNoHistorico(original, String(item.fixarVariacao));
  if (original && original !== nome) renomearNasReceitas(original, nome);
  SpreadsheetApp.flush();
  return { ok: true };
}

function renomearNasReceitas(antigo, novo) {
  const sh = SpreadsheetApp.getActive().getSheetByName("Receitas");
  if (!sh || sh.getLastRow() < 2) return;
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0];
  const col = headers.indexOf("Ingrediente") + 1;
  if (!col) return;
  const vals = sh.getRange(2, col, sh.getLastRow() - 1, 1).getDisplayValues();
  vals.forEach((r, i) => { if (r[0].trim() === antigo) sh.getRange(i + 2, col).setValue(novo); });
}

function excluirItem(nome, excluido) {
  const aba = abaItens();
  const linha = linhaDoItem(aba, nome);
  if (!linha) return { error: "item_nao_encontrado" };
  aba.sh.getRange(linha, coluna(aba, "Excluído")).setValue(excluido ? "sim" : "");
  SpreadsheetApp.flush();
  return { ok: true };
}

// ============================================================
// PREÇOS PAGOS — alimentada pelas notas de compra
// ============================================================
const SHEET_PRECOS = "Preços Pagos";
const PRECOS_HEADERS = ["Item", "Data", "Mercado", "Preço", "Unidade", "Variação"];

function lerPrecos() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_PRECOS);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, PRECOS_HEADERS.length).getDisplayValues();
}

// "dd/mm/aaaa" → "aaaammdd" para ordenar
function chaveData(d) { return String(d).split("/").reverse().join(""); }

// Marca com o tamanho as compras antigas que não tinham nenhum.
function fixarVariacaoNoHistorico(nome, variacao) {
  const sh = ensureSheet(SpreadsheetApp.getActive(), SHEET_PRECOS, PRECOS_HEADERS);
  if (sh.getLastRow() < 2) return;
  const alvo = nome.trim().toLowerCase();
  if (!sh.getRange(1, 6).getValue()) sh.getRange(1, 6).setValue("Variação");
  sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues().forEach((r, i) => {
    if (String(r[0]).trim().toLowerCase() === alvo && !String(r[5] || "").trim()) sh.getRange(i + 2, 6).setValue(variacao);
  });
}

// Últimas 5 compras do item, da mais recente para a mais antiga.
// Com variação: só as dela; as sem variação contam na padrão.
function getHistoricoPreco(nome, variacao, padrao) {
  const alvo = String(nome || "").trim().toLowerCase();
  const v = String(variacao || "").trim().toLowerCase();
  return lerPrecos()
    .filter(r => r[0].trim().toLowerCase() === alvo)
    .filter(r => {
      const rv = String(r[5] || "").trim().toLowerCase();
      return !v || rv === v || (!rv && !!padrao);
    })
    .sort((a, b) => chaveData(b[1]).localeCompare(chaveData(a[1])))
    .slice(0, 5)
    .map(r => ({ data: r[1], mercado: r[2], preco: Number(String(r[3]).replace(/[^0-9,.]/g, "").replace(",", ".")), unidade: r[4] }));
}

// Não duplica a mesma compra (item + data + mercado + preço)
function registrarPrecos(compras) {
  if (!compras || !compras.length) return { ok: true, added: 0 };
  const sh = ensureSheet(SpreadsheetApp.getActive(), SHEET_PRECOS, PRECOS_HEADERS);
  if (!sh.getRange(1, 6).getValue()) sh.getRange(1, 6).setValue("Variação");
  const chave = (i, d, m, p, v) => [String(i).trim().toLowerCase(), d, m, Number(String(p).replace(",", ".")).toFixed(2), String(v || "").trim().toLowerCase()].join("|");
  const vistos = {};
  lerPrecos().forEach(r => { vistos[chave(r[0], r[1], r[2], r[3], r[5])] = true; });
  const rows = [];
  compras.forEach(c => {
    if (!c || !c.item || !c.data || !(Number(c.preco) > 0)) return;
    const k = chave(c.item, c.data, c.mercado || "", c.preco, c.variacao);
    if (vistos[k]) return;
    vistos[k] = true;
    rows.push([c.item, "'" + c.data, c.mercado || "", Number(c.preco), c.unidade || "", c.variacao || ""]);
  });
  if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, PRECOS_HEADERS.length).setValues(rows);
  return { ok: true, added: rows.length };
}

// ============================================================
// ONDE COMPRAR — grava mercado, preço e validade numa lista salva
// itens: [{nome, mercado, preco, validade, corte}]
// ============================================================
function aplicarOfertas(id, itens, origem) {
  if (!id || !itens || !itens.length) return { error: "id_e_itens_required" };
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_LISTAS);
  if (!sh || sh.getLastRow() < 2) return { error: "not_found" };
  const ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  const i = ids.findIndex(r => r[0] === id);
  if (i < 0) return { error: "not_found" };
  const linha = i + 2;
  const estado = safeParse(sh.getRange(linha, 5).getValue()) || {};
  const lista = estado.lista || {};
  const nomes = {};
  Object.keys(lista).forEach(n => { nomes[n.toLowerCase()] = n; });
  const vistos = {}, fora = [];
  // Sugestões: ofertas fora da lista. Cada envio substitui as não aceitas.
  const sugestoes = itens.filter(x => x.sugestao);
  itens = itens.filter(x => !x.sugestao);
  let sugeridas = 0;
  if (sugestoes.length) {
    Object.keys(lista).forEach(n => {
      if (lista[n].sugestao && !lista[n].checked) { delete lista[n]; delete nomes[n.toLowerCase()]; }
    });
    const catalogo = {};
    getItens().forEach(it => {
      const n = String(it["Nome do Item"] || "").trim();
      if (n) catalogo[n.toLowerCase()] = n;
    });
    sugestoes.forEach(x => {
      const chave = String(x.nome || "").trim().toLowerCase();
      const nome = nomes[chave] || catalogo[chave];
      if (!nome || !x.mercado || (lista[nome] && lista[nome].checked)) { fora.push(x.nome); return; }
      const e = { qty: x.qty || 1, checked: false, fromPratos: [], fromInbox: [], sugestao: true,
        mercado: x.mercado, precos: {}, origem: origem || "Claude" };
      if (x.preco) e.precos[x.mercado] = x.preco;
      if (x.validade) { e.validades = {}; e.validades[x.mercado] = x.validade; }
      if (x.variacao) e.corteEscolhido = x.variacao;
      lista[nome] = e;
      sugeridas++;
    });
  }
  itens.forEach(x => {
    const nome = nomes[String(x.nome || "").trim().toLowerCase()];
    if (!nome || !x.mercado) { fora.push(x.nome); return; }
    const e = lista[nome];
    if (!vistos[nome]) {
      delete e.ofertas; delete e.validades; delete e.movido; delete e.pulados; delete e.corteManual; delete e.precoDe;
      e.mercado = x.mercado;
      e.precos = {};
      if (x.preco) e.precos[x.mercado] = x.preco;
      if (x.validade) { e.validades = {}; e.validades[x.mercado] = x.validade; }
      if (x.corte) e.corteEscolhido = x.corte;
      e.origem = origem || "Claude";
      vistos[nome] = true;
    }
    if (x.corte) {
      if (!e.ofertas) e.ofertas = {};
      e.ofertas[x.corte] = { mercado: x.mercado, preco: x.preco || "", validade: x.validade || "" };
    }
  });
  estado.lista = lista;
  sh.getRange(linha, 5).setValue(JSON.stringify(estado));
  sh.getRange(linha, 7).setValue(new Date());
  SpreadsheetApp.flush();
  return { ok: true, aplicados: Object.keys(vistos).length, sugeridas: sugeridas, fora: fora };
}

// ============================================================
// HELPERS
// ============================================================
function toIso(v) {
  if (!v) return "";
  if (v instanceof Date) return v.toISOString();
  return String(v);
}
function safeParse(s) {
  try { return JSON.parse(s); } catch (e) { return null; }
}
