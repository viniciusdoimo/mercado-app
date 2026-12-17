# Changelog

Histórico de mudanças importantes do projeto. Padrão [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/).

## [2.11.0] — 2026-12-17

### Adicionado
- "Mudar quantidade" no toque e segura do mercado (muda só a lista).
- "Como conta a quantidade" no item (unidade, kg, pacote, fardo; coluna `Unidade Venda`) e peso de cada um no formulário.
- Calculadora 🧮 para comparar preço por kg, L, unidade ou 100 m.

## [2.10.0] — 2026-12-17

### Adicionado
- Senha para gravar (propriedade `SENHA_ESCRITA` do Apps Script), pedida uma vez por aparelho.
- "Onde comprar" automático: ação `aplicarOfertas` grava mercado, preço e validade na lista, com a tag "✨ Claude".

## [2.9.0] — 2026-12-17

### Adicionado
- Tag "vence hoje" quando a oferta do mercado acaba no dia (importação aceita "até dd/mm").
- Total previsto e total pego, por mercado e no geral (itens por kg usam a coluna `Peso Médio g`).
- "Ver histórico de preço": últimas 5 compras (aba `Preços Pagos`).

## [2.8.0] — 2026-12-17

### Alterado
- "Não achado" passa a valer por mercado: o item some do bloco dos outros mercados até ser pedido.
- Toque e segura no mercado: mover, tirar desta lista ou mandar para Lembrados. Excluir da lista mestra só fora do modo mercado.

## [2.7.0] — 2026-12-16

### Adicionado
- Lista mestra: adicionar, editar, excluir e restaurar itens pelo app.
- Preço e mercado por corte (coluna `Preço Cortes` na aba Itens).
- Cartão "Internet" na Home com os itens aguardando compra online.
- Toque e segura no item para mover.

### Corrigido
- Mercado sem pendências não mostra mais "Tudo no carrinho" quando há não achados.

## [2.6.0] — 2026-12-16

### Adicionado
- ✕ marca o item como "não achado" (com tag); botão mostra/esconde os não achados em cada mercado.
- "Finalizar mercado": sobra vai para não achados, aba fica opaca e o progresso é salvo.
- Botão de copiar na tela da lista.

### Alterado
- "Finalizar tudo" fecha a compra; "próximo mercado" só aparece em lista sem mercados.
- Internet sempre por último; preço esperado em verde.

## [2.5.0] — 2026-12-16

### Adicionado
- Modo mercado: botões com os mercados da lista; ✕ passa o item para o próximo e, no último, vai para "Não encontrado".
- Importar lista aceita `(Mercado)` ou `(Mercado R$ 3,65/kg)` no fim da linha.
- Preço médio no item (colunas `Preço Médio` e `Unidade Preço` da aba Itens); preço esperado no modo mercado.

### Corrigido
- Importar não separa mais como "corte" os parênteses que fazem parte do nome do item.

Inclui também as melhorias que estavam na v2.4.1 local.

## [2.4.0] — 2026-08-03

Onda de robustez do salvamento. O usuário reportou que a lista **não salvava** — nem em "salvar", nem em "salvar e voltar pra Home" — depois de escolher os itens sem ir ao mercado na hora.

### Corrigido
- **Cada clique em salvar criava uma lista NOVA.** O `id` da lista só nascia no backend. Enquanto o POST não voltava (Apps Script leva ~10s), `STATE.listaAtivaId` continuava `null`, então todo clique seguinte mandava `id: null` e o `saveLista` inseria outra linha. Resultado real na planilha: **5 linhas idênticas criadas em 2 minutos**, e aí o 6º save morreu com `limite_atingido` (limite de 5 listas ativas) — que o usuário via como "não salva". O limite só é checado em `novaLista()`, na criação, não a cada save; por isso os duplicados passaram batido. Agora o id nasce no cliente (`novoId()`) **antes** do POST, e uma trava `_saveEmVoo` faz o clique repetido pegar carona no save em andamento em vez de disparar outro.
- **"Salvar e voltar" falhava em silêncio.** `voltarParaHome()` chamava `salvarListaAtiva().then(_sairParaHome)` sem loading e sem `.catch` — se o backend recusasse, nada acontecia na tela e o botão parecia morto (era o que o usuário descrevia). Agora tem overlay de carregando e mensagem de erro.
- **"Carregando pra sempre" quando o backend cai.** Os `fetch` não tinham teto de espera. Adicionado `API_TIMEOUT_MS` (30s) via `AbortController`; ao estourar, erro `tempo_esgotado` tratado.
- **Erros técnicos vazando pra tela.** Nova `msgErro()` traduz `limite_atingido`, `tempo_esgotado`, `Failed to fetch` e `HTTP 404` em texto que explica o que fazer, sempre deixando claro que a lista continua salva no aparelho.
- **Apagar lista era otimista demais.** A lista sumia da tela antes de o backend confirmar; se o delete falhasse, ela continuava ocupando uma das 5 vagas na planilha e o próximo save morria com `limite_atingido` sem explicação. Agora só some depois da confirmação — e o mesmo vale pro "Descartar lista".
- **Finalizar compra numa lista nunca salva não registrava nada.** `_executarFinalizacao` mandava `id: null`, o backend recusava com `id_e_dados_required` e o erro só ia pro `console.warn`: a compra não entrava no Histórico e os itens pendentes não voltavam pros Lembrados (o Histórico estava parado em 29/05/2026). Agora salva a lista antes de finalizar, congela o payload antes do reset otimista e avisa na tela se o servidor não confirmar.
- **Seção da tela Lista pulava de lugar ao desmarcar um item.** A ordem dos blocos de "Local em Casa" vinha da primeira aparição de cada local **entre os itens marcados**. Como vários locais aparecem em blocos não contíguos na aba `Itens` (`Geladeira` em 6 blocos, `Balcão - Prateleira` em 4, `Freezer` e `Gavetas - Pia` em 2), desmarcar o item que "abria" um local jogava a seção inteira pra outra posição — o caso reportado foi "tinha 2 pães, tirei 1 e o Balcão mudou de lugar". Agora `ordemCanonicaLocais()` deriva a ordem do catálogo completo, estável e independente do que está marcado.

### Adicionado
- **Botão "💾 salvar" que só salva** e mantém você na tela, separado do "💾 salvar e sair" que volta pra Home. Antes o único botão fazia as duas coisas.
- **Toast de confirmação** ("Lista salva ✓", "Lista apagada") pras ações que agora não trocam de tela.

### Backend (`apps-script.gs`)
- `saveLista` passa a respeitar o `id` mandado pelo cliente (`lista.id || Utilities.getUuid()`). É o que fecha a idempotência: um POST reenviado depois de timeout cai no ramo de UPDATE em vez de criar linha nova.
- ⚠️ Exige **nova versão da implantação** pra valer em produção (Implantar → Gerenciar implantações → Editar → Nova versão, pra manter a mesma URL).

## [2.3.2] — 2026-07-27

Hotfix: a busca (Lista, Mercado, Inbox) parou de funcionar completamente — digitar qualquer letra não filtrava nada e também não oferecia a opção de adicionar item novo.

### Corrigido
- **Item-fantasma sem nome travava toda busca.** A planilha `Mercado` republicada (fix da v2.3.1) passou a exportar uma linha em branco no fim do CSV de Itens (todas as células vazias). O `parseCSV` só pulava linha vazia de 1 coluna só, então essa linha virava um item com `"Nome do Item": ""`. Assim que o usuário digitava qualquer coisa na busca, `itemNome(it).toLowerCase()` quebrava nesse item (nome vazio → `undefined`), lançando uma exceção no meio do `renderLista`/`renderMercado`/render do Inbox — a função parava ali, então a tela nunca chegava a filtrar nem a mostrar o botão "+ adicionar". Com busca vazia funcionava normal (curto-circuito do `||` evitava o `.toLowerCase()`), por isso o bug só aparecia ao digitar.
- Fix em 3 camadas: `parseCSV` agora pula qualquer linha 100% em branco (não só linha de 1 coluna); `itemNome()` nunca mais retorna `undefined` (fallback `""`); `carregarDados` filtra itens sem nome antes de guardar em `DADOS`. `CACHE_KEY` bumped (`v1`→`v2`) pra descartar o cache de 7 dias que já tinha essa linha fantasma guardada.

### Observação
- A causa raiz é uma linha vazia sobrando na aba `Itens` da planilha (efeito colateral da republicação da v2.3.1) — o código agora tolera isso, mas vale checar/limpar a aba `Itens` na planilha se quiser confirmar a origem.

## [2.3.1] — 2026-07-27

Hotfix: app travava carregando infinitamente ao entrar no Cardápio/Compra, e Listas/Inbox/Histórico não salvavam nada.

### Corrigido
- **Link de publicação do Sheets morto (HTTP 410).** A publicação "Publicar na Web" da planilha `Mercado` tinha sido interrompida, então os 4 CSVs do catálogo (Itens, Pratos, Receitas, Cardápio) voltavam 410 — a tela de Cardápio ficava presa em "carregando dados..." pra sempre. Republicada a planilha (gerou um link novo) e atualizado `CSV_URLS` no `index.html` pro novo link.
- **Backend do Apps Script sem implantação ativa.** O projeto "Mercado Backend" nunca tinha uma implantação Web App ativa (ou foi apagada) — a URL antiga usada pelo app dava "arquivo não existe", então salvar/carregar Listas, Inbox e Histórico falhava silenciosamente (`Failed to fetch`). Criada uma implantação nova (executar como Eu, acesso Qualquer pessoa) e atualizado `APPS_SCRIPT_URL` no `index.html` pra URL nova.

### Observação
- Se a planilha for republicada de novo no futuro, o Google gera um link **novo** (`2PACX-...` muda) — é preciso atualizar `CSV_URLS` no código, não só republicar.
- Se o Apps Script precisar de nova implantação no futuro, prefira **editar a implantação existente** (Implantar → Gerenciar implantações → Editar → Nova versão) em vez de criar uma do zero, pra manter a mesma URL e não precisar mexer no código.

## [2.3.0] — 2026-07-18

Onda de robustez no celular: dois bugs de uso real reportados durante a compra.

### Corrigido
- **Perda de progresso no Mercado durante a compra.** Quando o navegador do celular descartava a aba (tela bloqueando/desbloqueando) e recarregava, o app **sempre voltava pra Home** em vez da tela do Mercado — porque o `init()` chamava `showTela("home")` e isso sobrescrevia `telaAtiva` **antes** de o código ler pra qual tela voltar. Ao reentrar no Mercado pelo botão, o `irParaMercado()` **zerava todos os itens já marcados**, perdendo o carrinho. Agora o reload restaura a tela do Mercado direto e o carrinho é preservado. (O `localStorage` já salvava a cada toque; o furo era o roteamento no load, não a persistência.)
- **Reentrar no Mercado virou "retomar", não "recomeçar".** `irParaMercado()` agora é **não-destrutivo**: só inicializa itens sem estado e preserva o progresso existente (`feito`/`naoTem`). O estado só é zerado de fato ao **finalizar** a compra. A vista (setores expandidos) só reseta numa compra nova sem progresso.
- **Busca "grudava" o foco e reabria o teclado sozinha.** Depois de usar a barra de pesquisa e sair sem concluir, o input mantinha o foco; ao tocar num item pra adicionar/remover, o teclado reabria sozinho. Causa: os handlers de item dão `e.preventDefault()` no `touchend` (evita clique-fantasma), o que **suprime o blur natural** ao tocar fora. Agora toda interação com item chama `blurBuscaAtiva()`, tirando o foco da busca explicitamente. Também dá `blur` ao trocar de tela.

### Adicionado
- **Screen Wake Lock no Mercado** (`navigator.wakeLock`): segura a tela ligada enquanto você está comprando, evitando o ciclo bloqueia/desbloqueia que fazia a aba ser descartada e recarregada. Repede o lock ao voltar pro app (o SO libera quando a aba fica oculta). Silencioso onde não há suporte (fallback seguro).

## [2.2.0] — 2026-06-17

Importar lista do WhatsApp como lista própria + guarnições por pessoa no Cardápio.

### Adicionado
- **Importar do WhatsApp** na Home: cola um texto e ele vira uma **lista livre nomeável e salvável** (aparece em "Listas salvas"). Antes a lógica de colar existia mas não tinha botão na interface.
- Botão **"📋 colar"** no header da Lista: adiciona (append) itens colados na lista aberta, sem resetar o que já estava.
- **Renomear lista**: o título da Lista virou clicável (toque pra renomear) — vale pra qualquer lista.
- **Tag `📋 importado`** (pill azul) e **fundo azul claro** nos itens que vieram de uma importação/colagem — no mesmo esquema visual da tag de Lembrados (📥).
- Cardápio: **guarnições por pessoa** na vista "Por semana" — refogado da Ce + salada do Vini, com bloco único "guarnições da semana" (Onda 5). Lê a nova coluna `Papel` do cardápio, com fallback pro formato antigo.

### Corrigido
- Parser de importação tratava **cabeçalhos de setor** do WhatsApp (`*Hortifruti*`, `*Açougue*`) como itens, criando itens-fantasma ao reimportar o próprio export. Agora cabeçalhos `*Texto*` são ignorados.

### Backend (planilha)
- ⚠️ Guarnições por pessoa exigem rodar o `sincronizar-cardapio.gs` novo na planilha e **republicar o CSV do Cardápio** (nova coluna `Papel`). Sem isso, a vista cai no comportamento antigo (salada por categoria).

## [2.1.0] — 2026-05-29

Refinamento UX e nova lógica de filtragem com tag `manual`.

### Adicionado
- Tag `manual` nos itens: itens com essa tag não aparecem automaticamente na Lista — só via cardápio ou busca
- Versão do app visível no rodapé da Home (`Mercado app · v2.1.0`)
- Filtro de busca no Cardápio (filtra pratos por nome)
- Botão "⊟ retrair tudo" no Cardápio por categoria
- Botão "⊟ retrair tudo" na Lista (acima dos grupos por local)
- Botão de copiar no header do Mercado (ícone 📋)
- Toast "✓ Copiado pro clipboard!" ao copiar lista

### Mudado
- Cardápio agora só popula a Lista com ingredientes que têm tag `semanal` (antes filtrava por setor)
- Lista divide visualmente em 3 grupos: na lista (agrupado por local), Fora da lista (vermelho, só items do tipo desmarcados), Catálogo (cinza, só com busca)
- Lembrados: add/remove agora é background (sem spinner) — mais rápido
- "Próximo mercado" não sai mais da tela — continua no Mercado e atualiza
- Loading só em ações críticas ("Salvar lista") — Finalizar e Apagar viraram background
- Campo de busca limpa ao trocar de tela (não mantém filtro stale)
- Layout do "Catálogo" padronizado entre Lembrados e Mercado
- Botão "→ próximo mercado" virou "próximo mercado" (sem seta)

### Removido
- Botão de copiar do footer do Mercado (movido pro header)

## [2.0.0] — 2026-05-28

Refactor grande pra modelo de Lembrados + listas salvas + perfil flexível.

### Adicionado
- Tela Home como entrada do app
- Lembrados (lista compartilhada eterna) acessível a qualquer momento
- Sistema de listas salvas (max 5 em paralelo)
- 3 tipos de compra: Semanal, Mensal, Livre
- Cardápio como primeira tela das compras Semanal/Mensal
- Histórico recente (3 últimos) no rodapé da Home
- Modal customizado de confirmação (botões com nomes ao invés de OK/Cancelar)
- Loading overlay em operações lentas
- Perfil em campo de texto livre (não mais hardcoded)
- Coluna `tags` no catálogo (`mensal`, `semanal`, ou ambos)
- Documentação completa: README, DEPLOY, DATA-MODEL, ARCHITECTURE

### Mudado
- "Outro mercado" mantém lista salva pra continuar depois
- "Finalizar" devolve pendentes/não-encontrados pra Lembrados automaticamente
- Mercado sem badges do cardápio (decisão de UX)
- "Fora da lista" vira "Catálogo" na Lista Livre
- Subtítulos das telas se adaptam ao contexto

### Removido
- Tela Sugestões mensais (substituída pelo fluxo direto Cardápio → Lista)

### Backend (Apps Script)
- Nova aba `Listas` (substitui `Sessões` antiga)
- Novos endpoints: `getListas`, `saveLista`, `deleteLista`, `finalizarLista`, `addInboxItems`
- Histórico mantém só 3 últimos automaticamente

## [1.0.0] — 2026-05-22

Primeira versão funcional.

### Adicionado
- Cardápio com pratos da semana
- Cruzamento ingredientes × catálogo
- Cortes alternativos de carne no Mercado
- Cache local via localStorage (7 dias)
- Inbox compartilhada via Apps Script
- Modal "Quem é você?" com botões Vini/Ce
- Deploy via GitHub Pages
