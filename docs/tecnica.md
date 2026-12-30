# Documentação técnica do Bancada

Para quem vai manter, adaptar ou avaliar o código. Vale para a versão 0.9.0. O uso das telas está no [manual](manual.md).

- [Visão geral](#visão-geral)
- [Organização do código](#organização-do-código)
- [Ambiente e comandos](#ambiente-e-comandos)
- [Configuração](#configuração)
- [Programa do Windows](#programa-do-windows)
- [Banco de dados](#banco-de-dados)
- [Regras de negócio](#regras-de-negócio)
- [API](#api)
- [Segurança e privacidade](#segurança-e-privacidade)
- [Backup e restauração](#backup-e-restauração)
- [Interface](#interface)
- [Testes](#testes)
- [Publicar uma versão](#publicar-uma-versão)
- [Hospedar](#hospedar)
- [Limites conhecidos](#limites-conhecidos)

## Visão geral

| Camada | Tecnologia |
|---|---|
| Interface | React 19, React Router e Vite, em TypeScript |
| Servidor | Node.js, Hono e Zod |
| Dados | SQLite embutido no Node (`node:sqlite`), em um arquivo |
| Janela | C# com WinForms e WebView2 |

```text
Bancada.exe (janela) ──inicia──> servidor.exe ──> bancada.db
      │                              ▲   └──────> backups
      └── http://localhost:4180 ─────┤
Celular da equipe ── rede local ─────┤
Página do cliente ── /acompanhar ────┘
```

O mesmo servidor atende a janela, os celulares e a página do cliente. Ele roda igual fora do programa instalado, o que permite hospedá-lo sem mudar o código. O Node executa os arquivos TypeScript do servidor diretamente, sem etapa de compilação.

## Organização do código

| Caminho | Conteúdo |
|---|---|
| `shared/domain.ts` | Tipos, rótulos e regras usados pelos dois lados: situação, valor devido, totais do caixa |
| `shared/messages.ts` | Textos do WhatsApp e troca das palavras entre chaves |
| `shared/theme.ts` | Cores prontas e tons derivados da cor da loja, com contraste conferido |
| `shared/nfe.ts` | Leitura do XML da nota do fornecedor |
| `shared/sheet.ts` | Leitura de `.xlsx` e `.csv` no navegador, sem dependências |
| `shared/importer.ts` | Reconhece as colunas da planilha e monta as linhas de clientes e peças |
| `shared/barcode.ts` | Código de barras Code 128 e códigos próprios da loja |
| `shared/pix.ts` | Validação de chave Pix e geração do código BR Code |
| `server/index.ts` | Entrada: escolhe entre servir, instalar e desinstalar |
| `server/app.ts` | Sessão, clientes, ordens, orçamento, fotos, página do cliente e administração |
| `server/export.ts`, `server/xlsx.ts` | Planilha do período e gravador de `.xlsx`, sem dependências |
| `server/management.ts` | Painel, pagamentos, saldos em aberto, estoque, caixa e relatórios |
| `server/sales.ts` | Vendas, trocas, devoluções, serviços prontos e despesas |
| `server/credit.ts` | Vendas a prazo: parcelas, recebimentos e abatimento |
| `server/used.ts` | Aparelhos usados e seus gastos |
| `server/shopping.ts` | Lista de compras, fornecedores e reserva de peças |
| `server/search.ts` | Busca geral |
| `server/queue.ts` | Fila de avisos |
| `server/goals.ts` | Metas e comparação com o mês anterior |
| `server/commissions.ts` | Pagamento de comissões |
| `server/imports.ts` | Importação de clientes e peças, e como desfazê-la |
| `server/privacy.ts` | Cópia e exclusão dos dados de um cliente |
| `server/outside.ts` | Outra oficina, aparelhos reserva e peças com defeito |
| `server/estimates.ts` | Orçamento rápido |
| `server/appointments.ts` | Horários marcados e visitas |
| `server/bench.ts` | Quadro, lugar do aparelho, laudo e consulta de garantias |
| `server/identity.ts` | Logo, listas de verificação, textos prontos e origens |
| `server/companies.ts` | Empresas e faturas |
| `server/insights.ts` | Tempo de conserto, custo dos retornos em garantia e origem dos clientes |
| `server/profit.ts` | Lucro por serviço, produto e marca, e peças paradas |
| `server/stock.ts` | Movimentação de estoque usada pelas outras partes |
| `server/customers.ts` | Escolha ou cadastro de cliente dentro de outra operação |
| `server/access.ts` | Verificação de permissões |
| `server/vault.ts` | Criptografia da segunda cópia |
| `server/bills.ts` | Contas a pagar |
| `server/inventory.ts` | Entrada pela nota e contagem de estoque |
| `server/followup.ts` | Agenda, telefones repetidos, histórico do aparelho e aparelhos esquecidos |
| `server/audit.ts` | Registro de mudanças |
| `server/intake.ts` | Senha do aparelho e assinaturas |
| `server/backup.ts` | Cópias diárias, segunda cópia e restauração |
| `server/network.ts` | Liga e desliga o acesso pela rede local |
| `server/desktop.ts` | Instalador, atalhos, desinstalador e arquivos embutidos |
| `server/db.ts` | Esquema, migrações e transações |
| `server/auth.ts` | Hash de senhas e tokens |
| `server/http.ts` | Validação, consultas e datas |
| `server/seed.ts` | Dados da demonstração |
| `src/lib.ts` | Chamadas à API, formatação e mensagens do WhatsApp |
| `src/theme.ts` | Aplica a cor da loja na página |
| `src/ui.tsx` | Componentes comuns: campos, avisos, etapas e botão do WhatsApp |
| `src/program.ts` | Conversa entre a página e a janela |
| `src/pages/` | Uma tela por arquivo |
| `build/instalador.ts` | Gera o instalador |
| `build/programa/Bancada.cs` | Janela do programa |
| `.github/workflows/testes.yml` | Testes a cada envio ao GitHub |
| `build/webview2/` | Componente da Microsoft, sem alterações |

## Ambiente e comandos

Exige Node.js 24 para rodar e Node.js 26 no Windows de 64 bits para gerar o instalador.

| Comando | O que faz |
|---|---|
| `npm install` | Baixa as dependências |
| `npm run dev` | Interface em `http://localhost:5173` e API na porta 4180, com recarga |
| `npm run build` | Confere os tipos e gera `dist/` |
| `npm start` | Servidor com a interface de `dist/`, na porta 4180 |
| `npm run demo` | Recria os dados fictícios e abre na porta 4181 |
| `npm test` | Testes automáticos |
| `npm run typecheck` | Só confere os tipos |
| `npm run instalador` | Gera `release/Bancada-Instalador.exe` |

O programa instalado também usa a porta 4180. Feche-o antes de usar `npm run dev` ou `npm start`, ou defina `PORT`. Os bancos são separados: o desenvolvimento usa `data/bancada.db`.

## Configuração

| Variável | Padrão | Uso |
|---|---|---|
| `PORT` | `4180` (`4181` na demonstração) | Porta |
| `HOST` | opção gravada em Ajustes | Fixa o endereço de escuta e desativa a opção na tela |
| `DB_PATH` | `data/bancada.db` | Arquivo do banco |
| `BACKUP_DIR` | pasta `backups` ao lado do banco | Pasta das cópias |
| `TZ` | fuso do computador | Define a virada do dia no caixa |

## Programa do Windows

### Arquivos instalados

| Local | Conteúdo |
|---|---|
| `%LOCALAPPDATA%\Programs\Bancada` | `Bancada.exe`, `servidor.exe`, três DLLs do WebView2 e a pasta `backups` |
| `%LOCALAPPDATA%\Bancada` | `bancada.db`, `bancada.log`, cópias de migração e `interface` (perfil do WebView2) |

A instalação é por usuário e não pede permissão de administrador. O desinstalador remove programa, atalhos e registro, e mantém dados e backups.

### Um executável, três papéis

`servidor.exe` é o Node com o servidor, a interface e a janela embutidos ([SEA](https://nodejs.org/api/single-executable-applications.html)). É o mesmo arquivo que o instalador:

| Como é aberto | O que faz |
|---|---|
| Fora da pasta de instalação | Instala ou atualiza |
| Com `--servir` | Liga o servidor (é o que `Bancada.exe` usa) |
| Com `--desinstalar` | Desinstala |
| Na pasta de instalação, sem opção | Abre `Bancada.exe` |

`--silencioso` responde "sim" aos avisos e os grava no log. Serve para testes e instalação em lote.

### Janela

`Bancada.exe` inicia o servidor, espera `/api/session` responder e mostra a interface.

- **Instância única:** um mutex impede duas janelas. A segunda abertura traz a primeira para a frente.
- **Encerramento:** a janela segura aberta a entrada padrão do servidor. Quando ela fecha, ou cai, o servidor faz o último backup e sai. A janela espera até 30 segundos, ou 4 se o Windows estiver desligando.
- **Links:** endereços do próprio sistema abrem em outra janela do programa. Os demais abrem no navegador padrão.
- **Mensagens da página:** `minimizar`, `tela-cheia`, `fechar` e `escolher-pasta`. A resposta da última é `pasta:<caminho>`. Mensagens de outras origens são ignoradas.

O código é compilado com o `csc.exe` do .NET Framework, que aceita até o C# 5. Não use recursos mais novos da linguagem.

## Banco de dados

SQLite em modo WAL, com chaves estrangeiras ativas e `secure_delete`, que sobrescreve o conteúdo apagado.

| Tabela | Conteúdo |
|---|---|
| `shop` | Uma linha com os dados e opções da loja |
| `users`, `sessions` | Funcionários e sessões abertas |
| `customers` | Clientes |
| `orders` | Ordens, com situação, orçamento, garantia, taxa, verificação e senha do aparelho |
| `order_items` | Itens do orçamento, com o custo da peça no momento. `choice` agrupa alternativas, `optional` marca o que pode ser tirado e `chosen`, o que vale |
| `order_lines` | Visão com os itens que valem (`chosen = 1`) e `total_cents`, já sem o desconto. Use-a em qualquer soma |
| `order_stages` | Quando a ordem entrou em cada situação. Preenchida por gatilhos |
| `order_events` | Histórico, público ou interno |
| `photos`, `signatures` | Imagens JPEG e PNG, guardadas no próprio banco |
| `payments` | Pagamentos e devoluções das ordens |
| `parts`, `stock_movements` | Estoque e movimentações |
| `sales`, `sale_items`, `sale_payments` | Vendas de balcão, itens e formas de pagamento |
| `sale_returns`, `sale_return_items` | Devoluções. Em uma troca, apontam para a venda nova |
| `sale_installments`, `installment_payments` | Parcelas de vendas a prazo e o que foi recebido ou abatido |
| `sale_notices` | Cobranças abertas no WhatsApp, por venda |
| `commission_payments` | Comissões pagas. `orders.commission_payment_id` aponta para cá |
| `used_devices`, `used_costs` | Aparelhos comprados para revenda e seus gastos |
| `claims` | Peças com defeito e o acerto com o fornecedor |
| `outsourced` | Envios para outra oficina. `expense_id` aponta para a despesa do pagamento |
| `loaners`, `loans` | Aparelhos reserva e empréstimos, com a assinatura do termo |
| `estimates` | Orçamentos rápidos |
| `appointments` | Horários marcados. Guarda nome e telefone, sem exigir cadastro. `order_id` aponta para a ordem aberta no atendimento |
| `company_invoices` | Faturas de empresas. `orders.company_invoice_id` e `payments.company_invoice_id` apontam para cá |
| `imports`, `import_rows` | Planilhas importadas e o que cada uma criou ou mudou |
| `suppliers` | Telefone de cada fornecedor ou oficina, pelo nome |
| `invoices` | Notas de fornecedor já importadas |
| `bills` | Contas a pagar. `expense_id` aponta para a despesa do pagamento, e `next_id`, para a conta do mês seguinte |
| `notices` | Conversas abertas no WhatsApp, por ordem |
| `audit` | Registro de mudanças |
| `services` | Serviços com preço pronto |
| `expenses` | Despesas |
| `cash_movements` | Sangrias (`out`) e reforços (`in`) |
| `cash_closings` | Fechamentos de caixa, um por dia |

Convenções:

- **Dinheiro** é inteiro em centavos (`*_cents`).
- **Instantes** são texto ISO em UTC (`*_at`). **Dias** são `AAAA-MM-DD` no fuso do servidor (`day`, `due_date`, `warranty_until`).
- **Lançamentos** financeiros não são apagados: recebem `voided_at`.
- **`orders.checklist`, `orders.checklist_out` e `orders.unlock`** guardam JSON, ou texto vazio. **`users.permissions`** guarda uma lista em JSON. **`shop.messages`** guarda só os textos diferentes do original. **`shop.checklists`**, **`shop.ready_texts`** e **`shop.sources`** ficam vazios enquanto forem iguais aos do sistema.
- **Percentuais** são inteiros em centésimos (`commission_bps`, `debit_fee_bps`: 1250 é 12,5%). **`shop.installment_fees`** é uma lista em JSON com as taxas de 2x a 12x, e `null` herda a anterior.

### Migrações

`MIGRATIONS`, em `server/db.ts`, é uma lista, e `PRAGMA user_version` guarda quantas já foram aplicadas. Para mudar o esquema, acrescente um item no fim e **nunca edite um já publicado**. Antes de atualizar um banco em uso, o sistema cria a cópia `bancada.db.v<versão>.bak`.

## Regras de negócio

### Situação e orçamento

A ordem tem duas informações separadas: a situação (`status`) e o orçamento (`quote_status`: `none`, `sent`, `approved` ou `rejected`). `awaiting_approval`, `approved` e `rejected` só são definidas pelo fluxo do orçamento. As demais são manuais.

`statusBlock` impede duas mudanças: com o orçamento enviado, só é possível cancelar; com ele recusado, não se inicia o conserto nem se espera peça.

`waiting_part` guarda peça, fornecedor e previsão em `orders.part_*`. A API só os devolve à equipe e enquanto a ordem está nessa situação.

`quote_version` aumenta a cada envio. A resposta do cliente informa a versão que ele viu, e uma versão antiga recebe erro 409.

`quote_until` é preenchido no envio com `shop.quote_days` (0 deixa vazio). Depois desse dia, a rota pública recusa a resposta com 409. `renew` recalcula o prazo sem mudar a versão, e a equipe pode registrar a resposta mesmo com o prazo vencido.

#### Opções

Itens com o mesmo `choice` são alternativas, e exatamente uma vale. Itens com `optional` podem ser desmarcados. `chooseItems`, em `shared/domain.ts`, valida a escolha na tela e no servidor. A aprovação grava `chosen` e registra a escolha no histórico. Estoque, caixa, comissão e relatórios leem `order_lines`, nunca `order_items` direto.

### Permissões

`users.role` é `admin`, `technician` ou `attendant`. `can(user, permissão)` é verdadeiro para administradores e, para os demais, consulta `users.permissions`. No servidor, `requires` responde 403. A interface esconde os botões com a mesma função, mas quem decide é o servidor. Ao atualizar para a versão 0.6.0, os técnicos existentes recebem as permissões do que já podiam fazer.

### Valor devido

`dueCents` é a única fonte do valor devido:

| Caso | Valor |
|---|---|
| Ordem cancelada | 0 |
| Orçamento recusado | Taxa de diagnóstico da ordem |
| Outros | Soma dos itens, menos o desconto |

A taxa é copiada da loja na abertura da ordem, então mudar o padrão não afeta as antigas. Enquanto o orçamento está enviado, aprovado ou recusado, ela só pode diminuir.

### Desconto

A ordem guarda `discount_bps` ou `discount_cents`, nunca os dois. `applyDiscount` divide o valor entre os itens escolhidos, em `order_items.discount_cents`, com `spreadCents`, que não perde centavos. Isso mantém corretos o lucro por item, a comissão e as devoluções. A divisão é refeita quando os itens ou a escolha mudam. Na venda, `sale_items.discount_cents` funciona do mesmo jeito.

`discountLimit` devolve o máximo da pessoa (`users.max_discount_bps`). Na venda, o limite compara o total com o preço cadastrado, então reduzir o preço e dar desconto somam. Com o orçamento já enviado, o desconto só pode aumentar.

### Estoque

`syncStock` compara o que a ordem deveria ter retirado com o que as movimentações registram e lança só a diferença. Por isso, pode ser chamada quantas vezes for preciso. As peças ficam retiradas em `repairing`, `ready` e `delivered`, exceto com o orçamento recusado. Em `waiting_part` nada muda: o que já foi retirado continua retirado. O estoque nunca fica negativo.

#### Reserva

`reservations` calcula na hora, sem tabela própria: soma o que falta retirar para ordens aprovadas e distribui o estoque por ordem de aprovação. `checkFree` impede que vendas, usados e outras ordens levem o que está separado. `useReserved: true` ignora a reserva e exige a permissão `stock`.

### Caixa e relatórios

- `cashTotals` soma pagamentos e vendas e desconta despesas. O fechamento usa só a parte em dinheiro, mais reforços e menos sangrias, que não entram em nenhuma outra conta.
- `fee_cents` guarda a taxa da maquininha de cada pagamento e venda, calculada por `cardFee` no recebimento, conforme o número de parcelas. Na devolução, é negativa.
- A soma de `sale_payments` e `sale_installments` é igual ao total da venda, menos o crédito de troca.
- O caixa conta uma parcela no dia em que ela é recebida. O lucro conta a venda inteira no dia dela.
- Com o dia fechado, nada é lançado, estornado ou cancelado nele.
- O lucro usa ordens **entregues** no período, taxas, vendas, custo das peças e despesas em que `countsAsCost` é verdadeiro. O quadro de dinheiro usa a data do **recebimento** e todas as despesas.

### Venda a prazo

- Exige cliente e a permissão `credit`. Os vencimentos começam a partir de hoje e seguem a ordem das parcelas.
- Uma devolução abate primeiro as parcelas em aberto, da última para a primeira. O abatimento fica em `installment_payments` com `return_id` e não aparece no caixa.
- Uma venda com parcela recebida não pode ser cancelada antes do estorno.

### Fila de avisos

`messageQueue` monta a lista a cada consulta, com as ordens, as parcelas e os registros de `notices` e `sale_notices`. Um aviso só conta se veio depois do fato que o gerou, então um orçamento refeito volta à fila. Os prazos de repetição estão em `REPEAT`.

### Verificação

`Checklist` liga cada teste ao resultado. Os cinco testes que vêm com o sistema usam uma chave curta (`screen`, `camera`…), e os criados pela loja usam o próprio nome. `checkLabel` e `checkKey` convertem entre os dois. `checksFor` escolhe a lista do tipo de aparelho. A lista feita fica gravada na ordem, então mudar os ajustes não altera ordens abertas, e a API recusa uma correção em que falte algum teste já registrado.

### Quadro, lugar e laudo

O quadro usa `POST /orders/:id/status`, com as mesmas travas da página da ordem. `orders.shelf` é apagado na entrega. O laudo fica em `orders.report_*`. Lugar e laudo só vão para a equipe.

### Compatibilidade e reajuste

`fitsDevice` compara o modelo da ordem com cada item de `parts.fits`, sem marca, acentos ou capacidade em GB. O modelo precisa ser igual ou terminar com o texto da peça, para "iPhone 12" não valer para "iPhone 12 Pro". `adjustPrice` calcula o reajuste na tela, e `PUT /parts/prices` recebe o preço antigo e o novo de cada peça: se algum mudou no caminho, nada é gravado.

### Horários marcados

Mudar o dia ou a hora volta a situação para `open` e limpa `notified_at`, para o cliente ser avisado de novo. `POST /orders` com `appointmentId` marca o horário como atendido.

### Fora da loja

- **Outra oficina:** `outsourced.cost_cents` entra no lucro pela ordem entregue. A despesa do pagamento é do tipo `outsourcing`, que `countsAsCost` ignora para não contar duas vezes. `undo` desfaz um passo por vez: pagamento, volta e envio.
- **Aparelho reserva:** um índice único impede dois empréstimos abertos do mesmo aparelho.
- **Peça com defeito:** `from_stock` separa a peça que sai do estoque agora da que já tinha saído por uma ordem ou venda, cujo custo já foi contado. A troca devolve a unidade ao estoque; `recovered_cents` guarda o valor recuperado.

### Faturas de empresas

`customers.billing_days` liga a cobrança por fatura. Fechar inclui as ordens entregues com saldo até o dia escolhido, e `totalCents` leva o valor que estava na tela: se mudou, a rota responde 409. Um pagamento vira um registro em `payments` por ordem, da mais antiga para a mais nova, todos com o mesmo `created_at`, que identifica o pagamento no estorno. Por isso, caixa e saldos funcionam sem tratamento especial.

### Tempo e garantia

`timeReport` soma o tempo entre as linhas de `order_stages`. O prazo para prometer é o valor que cobre `PROMISE_SHARE` das ordens, arredondado para cima. Para ordens anteriores à versão 0.8.0, a migração recria as etapas pelo histórico. `warrantyReport` atribui o retorno ao responsável pela ordem original.

`sourceReport` agrupa clientes novos, ordens entregues e vendas por `customers.source`, e desconta as devoluções no dia em que acontecem.

### Código de barras

`code128` usa o conjunto C para números e o B para o resto. `moduleDots` ajusta a largura das barras a pontos inteiros de uma impressora de 203 dpi; sem isso, a etiqueta de 40 mm não é lida. `internalCode` gera um EAN-13 com prefixo 2, reservado para uso interno.

### Metas

As metas ficam em `shop.goal_*` e valem para todos os meses. No mês corrente, a comparação vai até o mesmo dia do mês anterior; no último dia do mês, usa o mês anterior inteiro.

### Troca e devolução

- Uma devolução não altera a venda original: ela é lançada no próprio dia, e `sale_return_items` limita a quantidade ao que foi vendido.
- Na troca, `sales.credit_cents` guarda a parte paga com a devolução. A soma de `sale_payments` é o total menos esse crédito. Sobra de crédito volta como dinheiro na própria devolução.
- Item com defeito não volta ao estoque, e o custo dele continua no lucro como perda.
- Cancelar a venda nova desfaz a troca inteira.

### Aparelhos usados

A compra e os gastos em dinheiro geram despesas do tipo `devices`, que `countsAsCost` ignora. O custo entra no lucro pela venda, em `sale_items.cost_cents`, com a soma da compra e dos gastos. Essas despesas só podem ser desfeitas pela tela do aparelho.

### Lista de compras

A quantidade sugerida considera o estoque, o que as ordens aprovadas ainda vão retirar e o que já foi pedido (`parts.ordered_quantity`). `receiveStock` abate o pedido a cada entrada. Peças fora do estoque vêm de `orders.part_*`.

### Contas a pagar

Pagar cria uma despesa no dia e, se a conta for mensal, a do mês seguinte. `bills.day` guarda o dia original, para uma conta do dia 31 voltar ao 31 depois de fevereiro. Cancelar a despesa limpa `expense_id` e reabre a conta; `next_id` evita que um segundo pagamento duplique o mês seguinte.

### Nota do fornecedor e contagem

O navegador lê o XML e envia só os itens conferidos. O código da unidade tributável tem preferência sobre o da caixa, e o custo unitário é `(produto − desconto + frete + seguro + outros + IPI + ICMS-ST) / quantidade`. A chave da nota é única em `invoices`. O sistema não valida a assinatura da nota nem consulta a Sefaz.

Na contagem, cada item leva a quantidade que o sistema tinha quando começou a ser contado. Se ela mudou, a rota recusa tudo com 409.

### Telefone e aparelho

`phoneKey` compara DDD e os 8 últimos números. O cadastro com telefone já usado recebe 409, a não ser que venha com `samePhone: true`. A busca por série ignora maiúsculas, espaços, traços, pontos e barras, e exige 5 caracteres.

### Registro de mudanças

`describeChanges` compara antes e depois e gera o texto. A gravação fica na mesma transação da mudança quando a rota usa uma. Senhas e códigos nunca entram no texto.

### Comissão

`updateCommission` grava `orders.commission_cents` ao mudar a situação ou o responsável. Fora de `delivered`, sem responsável ou com o orçamento recusado, o valor é 0. O relatório soma o que foi gravado, então mudar percentual ou base não altera entregas anteriores.

Pagar grava `commission_payment_id` em cada ordem e cria uma despesa do tipo `salaries`. Depois disso, a comissão da ordem não é recalculada, e o responsável não pode ser trocado. `totalCents` leva o valor que estava na tela: se mudou, a rota responde 409. Com `method: null`, o pagamento é registrado sem despesa.

### Importação de planilha

O navegador lê o arquivo e envia só as linhas. Com `check: true`, a rota faz as contas e não grava. Clientes são comparados por `phoneKey`; peças, pelo código e depois pelo nome. A importação grava tudo ou nada.

`import_rows` guarda o estado de cada registro logo depois da importação; de clientes, só um resumo criptográfico. Ao desfazer, o que mudou desde então ou já está em uso é mantido.

### Exclusão dos dados de um cliente

`erase` limpa os campos do cadastro e das ordens, troca o token do link, apaga fotos, assinaturas, laudo, horários marcados com o mesmo telefone e os registros do histórico com texto livre, e troca o nome e o telefone no registro de mudanças. A linha do cliente continua, com `erased_at`, para não quebrar as ligações. A rota recusa com 409 quem tem ordem em andamento, saldo ou aparelho usado vendido à loja.

### Saldos em aberto

`openBalances` aplica `dueCents` às ordens entregues e canceladas. Saldo positivo é dívida do cliente; negativo, devolução pendente.

### Garantia

É calculada na entrega com os dias configurados na loja, exceto com o orçamento recusado. Acionar a garantia cria uma ordem com `warranty_of` apontando para a original.

### Pix

`pixPayload` monta um BR Code estático com chave, valor, nome, cidade, identificador e CRC-16. Nome e cidade vão sem acento, com até 25 e 15 caracteres. O identificador é `OS` mais o número da ordem, ou `VENDA`. Não há consulta ao banco: a confirmação é manual.

## API

Todas as rotas começam com `/api` e trocam JSON, exceto o envio de fotos, que usa `image/jpeg`, e a planilha, que devolve `.xlsx`. Métodos diferentes de `GET` exigem o `Content-Type` correspondente. Erros têm o formato:

```json
{ "error": "Mensagem para a pessoa", "fields": { "customer.phone": "Informe o telefone com DDD." } }
```

| Código | Significado |
|---|---|
| 400 | Dados inválidos |
| 401 | Sem sessão |
| 403 | Exige administrador ou uma permissão |
| 404 | Não encontrado |
| 409 | A regra de negócio não permite agora |
| 429 | Muitas tentativas de login |

### Públicas

| Rota | Uso |
|---|---|
| `GET /session` | Sessão atual e se falta configurar |
| `POST /setup` | Cria o primeiro administrador. Funciona uma vez |
| `POST /login`, `POST /logout` | Entrar e sair |
| `POST /recover` | Troca a senha de um administrador com o código de recuperação |
| `GET /logo` | Logo da loja em PNG |
| `GET /public/:token` | Dados da ordem para o cliente |
| `GET /public/:token/photos/:photo` | Foto da ordem |
| `POST /public/:token/decision` | Aprova ou recusa o orçamento, com os itens escolhidos (`chosen`) |

### Equipe

| Rota | Uso |
|---|---|
| `GET /dashboard` | Painel do dia |
| `GET /search` | Busca geral (`q`), com até 6 resultados por tipo |
| `GET /queue` | Fila de avisos |
| `GET /team` | Administradores e técnicos ativos, para escolher o responsável |
| `GET /agenda` | Ordens em aberto para 7 dias a partir de `from`, mais as atrasadas e as sem data, e os horários marcados |
| `POST /appointments`, `GET /appointments/:id`, `PUT /appointments/:id` | Horários marcados. `POST /orders` aceita `appointmentId` |
| `POST /appointments/:id/status`, `POST /appointments/:id/notices` | `open`, `done`, `missed` ou `canceled`, e registro do lembrete |
| `GET /board` | Ordens abertas para o quadro (`mine`) |
| `GET /shelves`, `PUT /orders/:id/shelf` | Lugares já usados e lugar do aparelho |
| `PUT /orders/:id/report` | Laudo técnico (`text`, `verdict`) |
| `GET /warranties` | Garantias de consertos e vendas (`state`: `active`, `soon` ou `expired`; `q`, `offset`; 100 por página) |
| `GET /network` | Situação do acesso pela rede |
| `POST /password` | Troca a própria senha |
| `GET /customers`, `POST /customers` | Busca (`q`) e cadastro |
| `GET /customers/by-phone`, `GET /customers/duplicates` | Donos de um telefone (`phone`) e grupos de telefone igual |
| `GET /devices` | Ordens do mesmo número de série (`serial`) |
| `GET /forgotten` | Aparelhos prontos há 30 dias ou mais |
| `GET /customers/:id`, `PUT /customers/:id` | Cliente com as ordens e as compras, e edição |
| `GET /orders`, `POST /orders` | Lista (`status`, `q`, `mine`, `offset`; 50 por página) e abertura |
| `GET /orders/:id`, `PUT /orders/:id` | Ordem completa, e edição do aparelho e diagnóstico |
| `PUT /orders/:id/technician` | Responsável |
| `PUT /orders/:id/due` | Previsão de entrega |
| `PUT /orders/:id/checklist`, `PUT /orders/:id/checklist/out` | Verificação na entrada e na saída |
| `PUT /orders/:id/unlock` | Senha do aparelho |
| `PUT /orders/:id/fee` | Taxa de diagnóstico |
| `PUT /orders/:id/items` | Itens do orçamento |
| `PUT /orders/:id/discount` | Desconto, em `discountBps` ou `discountCents` |
| `POST /orders/:id/outsourced`, `PUT /outsourced/:id` | Envia para outra oficina e corrige o envio |
| `POST /outsourced/:id/return`, `POST /outsourced/:id/pay`, `POST /outsourced/:id/undo` | Volta, pagamento e desfazer |
| `POST /orders/:id/loans`, `GET /loans/:id`, `PUT /loans/:id` | Empresta um reserva, lê e muda a data |
| `POST /loans/:id/return`, `POST /loans/:id/signature`, `GET /loans/:id/signature` | Devolução e assinatura do termo |
| `POST /loaners`, `PUT /loaners/:id` | Aparelhos reserva |
| `GET /outside` | Tudo o que está fora da loja, com os últimos acertos |
| `POST /claims`, `POST /claims/:id/sent`, `POST /claims/:id/resolve`, `POST /claims/:id/undo` | Peças com defeito |
| `GET /estimates`, `POST /estimates`, `GET /estimates/:id`, `PUT /estimates/:id` | Orçamentos rápidos. `POST /orders` aceita `estimateId` |
| `POST /estimates/:id/lost`, `POST /estimates/:id/reopen`, `POST /estimates/:id/notices` | Não quis, reabre e registra a mensagem |
| `GET /companies`, `PUT /customers/:id/billing` | Empresas e ordens a faturar (`until`), e cobrança por fatura (`days`) |
| `POST /companies/:id/invoices`, `GET /company-invoices/:id`, `PUT /company-invoices/:id` | Fecha, lê e muda o vencimento da fatura |
| `POST /company-invoices/:id/payments`, `POST /company-invoices/:id/payments/void` | Recebe e estorna |
| `POST /company-invoices/:id/void`, `POST /company-invoices/:id/notices` | Cancela e registra o envio |
| `POST /orders/:id/quote` | `send`, `approve`, `reject`, `renew` ou `reopen`. `approve` aceita `chosen`, com os itens escolhidos |
| `POST /orders/:id/status` | Situação. Com `waiting_part`, aceita `part` (`description`, `supplier`, `eta`) |
| `POST /orders/:id/warranty` | Abre ordem de garantia |
| `POST /orders/:id/notes` | Anotação |
| `POST /orders/:id/notices` | Registra que a conversa do WhatsApp foi aberta (`kind`) |
| `POST /orders/:id/photos/:stage` | Envia foto (`in` ou `out`) |
| `GET /orders/:id/photos/:photo`, `DELETE /orders/:id/photos/:photo` | Lê e exclui foto |
| `POST /orders/:id/signatures/:stage`, `GET /orders/:id/signatures/:stage` | Grava e lê assinatura |
| `POST /orders/:id/payments` | Pagamento ou devolução |
| `POST /orders/:id/payments/:payment/void` | Estorno |
| `GET /parts`, `POST /parts`, `PUT /parts/:id` | Estoque |
| `PUT /parts/prices` | Reajuste em lote, tudo ou nada |
| `GET /parts/:id/movements`, `POST /parts/:id/movements` | Movimentações |
| `POST /parts/codes` | Cria código da loja para peças sem código (`ids`) |
| `POST /parts/entries` | Entrada de várias peças, tudo ou nada |
| `GET /invoices/:key`, `POST /parts/invoice` | Consulta se a nota já entrou, e importa os itens. `bills` exige administrador |
| `POST /parts/count` | Contagem de estoque, tudo ou nada |
| `GET /balances` | Saldos em aberto |
| `GET /services`, `POST /services`, `PUT /services/:id` | Serviços prontos |
| `GET /sales`, `GET /sales/:day` | Busca de vendas (`q`, `offset`) e vendas de um dia |
| `GET /sales/:id`, `POST /sales`, `POST /sales/:id/void` | Venda completa, registro (com `customer`, `discountCents`, `warrantyDays`, `installments`, `useReserved` e `exchange`) e cancelamento |
| `POST /sales/:id/returns`, `POST /sales/:id/returns/:return/void` | Devolução e cancelamento dela |
| `GET /installments` | Parcelas em aberto |
| `POST /sales/:id/installments/:item/payments`, `POST /sales/:id/receipts/:receipt/void` | Recebe uma parcela e estorna |
| `PUT /sales/:id/installments/:item` | Muda o vencimento |
| `POST /sales/:id/notices` | Registra a cobrança aberta no WhatsApp |
| `GET /used`, `POST /used`, `GET /used/:id`, `PUT /used/:id` | Aparelhos usados |
| `POST /used/:id/cancel` | Cancela a compra |
| `POST /used/:id/costs`, `POST /used/:id/costs/:cost/remove` | Gastos do aparelho |
| `GET /shopping`, `POST /shopping/ordered` | Lista de compras e marcação do que foi pedido |
| `GET /suppliers`, `PUT /suppliers` | Telefones dos fornecedores |

### Administrador

As rotas de `/admin/cash` também aceitam a permissão `cash`, exceto reabrir o caixa.

| Rota | Uso |
|---|---|
| `PUT /admin/shop` | Dados da loja |
| `PUT /admin/theme` | Cor do sistema |
| `PUT /admin/logo`, `DELETE /admin/logo` | Logo, em PNG de até 240 mil caracteres em base64 |
| `PUT /admin/lists` | Listas de verificação, textos prontos e origens |
| `GET /admin/audit` | Registro de mudanças (`area`, `offset`; 50 por página) |
| `POST /admin/customers/merge` | Junta dois cadastros (`keep`, `remove`) |
| `GET /admin/customers/:id/export`, `POST /admin/customers/:id/erase` | Cópia (`.zip`) e exclusão dos dados do cliente |
| `POST /admin/import/customers`, `POST /admin/import/parts` | Importa linhas de uma planilha. `check` só confere |
| `GET /admin/imports`, `POST /admin/imports/:id/undo` | Últimas importações (`kind`) e desfazer |
| `GET /admin/commissions`, `POST /admin/commissions` | Comissões em aberto até um dia (`until`) e pagamento |
| `GET /admin/commissions/:id`, `POST /admin/commissions/:id/void` | Demonstrativo e cancelamento |
| `GET /admin/goals`, `PUT /admin/goals` | Resultado do mês (`month`) e metas |
| `GET /admin/bills`, `POST /admin/bills`, `PUT /admin/bills/:id` | Contas a pagar |
| `POST /admin/bills/:id/pay`, `POST /admin/bills/:id/cancel` | Paga e exclui conta |
| `PUT /admin/messages` | Textos do WhatsApp e link de avaliação |
| `POST /admin/recovery-code` | Gera o código de recuperação de quem está logado |
| `PUT /admin/network` | Liga ou desliga o acesso pela rede |
| `GET /admin/users`, `POST /admin/users`, `PUT /admin/users/:id` | Funcionários |
| `PUT /admin/users/:id/password` | Redefine a senha de outra pessoa |
| `GET /admin/cash/:day` | Movimento do dia |
| `POST /admin/cash/:day/closing`, `DELETE /admin/cash/:day/closing` | Fecha e reabre o caixa |
| `POST /admin/cash/:day/expenses`, `POST /admin/cash/:day/expenses/:id/void` | Despesas |
| `POST /admin/cash/:day/movements`, `POST /admin/cash/:day/movements/:id/void` | Sangria e reforço (`kind`: `out` ou `in`) |
| `GET /admin/times`, `GET /admin/warranties` | Tempo de conserto e retornos em garantia (`from`, `to`) |
| `GET /admin/reports` | Relatório (`from`, `to`) |
| `GET /admin/sources` | Origem dos clientes (`from`, `to`) |
| `GET /admin/profit` | Lucro por serviço, produto e marca (`from`, `to`) |
| `GET /admin/export` | Planilha do período (`from`, `to`) |
| `GET /admin/backup`, `POST /admin/backup` | Situação e cópia imediata |
| `PUT /admin/backup/copy` | Pasta da segunda cópia, com senha opcional |
| `PUT /admin/backup/password` | Senha da segunda cópia. Vazia, desliga |
| `POST /admin/backup/restore` | Restaura uma cópia, com `password` se ela for protegida |

## Segurança e privacidade

- **Senhas** usam scrypt com sal. O login leva o mesmo tempo quando o e-mail não existe e bloqueia por 15 minutos após 10 erros.
- **Código de recuperação:** 20 letras e números sorteados, por administrador e de uso único. O banco guarda só o hash, e as tentativas contam no mesmo limite do login.
- **Sessões** duram 14 dias. O banco guarda só o hash do token, e o cookie é `HttpOnly` e `SameSite=Lax`, além de `Secure` sob HTTPS.
- **CSRF:** exigir JSON ou JPEG obriga o navegador a fazer uma verificação prévia, que barra outros sites.
- **Página do cliente:** o endereço usa um token aleatório de 128 bits. A resposta é montada campo a campo, e um teste garante que dados internos não aparecem.
- **Arquivos:** fotos e assinaturas são conferidas pelo conteúdo, têm limite de tamanho e são sempre buscadas junto com a ordem. O navegador regrava as fotos, o que descarta a localização.
- **Rede:** por padrão, só o próprio computador acessa. Ligado na rede local, o tráfego é HTTP, sem criptografia.
- **Conteúdo:** a política de segurança do navegador só aceita scripts do próprio sistema.

O banco e as cópias locais **não são criptografados**, e a segunda cópia só é quando tem senha. Eles contêm nome, telefone, CPF ou CNPJ, fotos, assinaturas e, até a entrega, a senha do aparelho. Quem copia um arquivo sem senha lê tudo. A loja é responsável por esses dados perante a LGPD.

## Backup e restauração

- A cópia usa a função de backup do SQLite, então é íntegra mesmo com o sistema em uso.
- Existe um arquivo por dia (`bancada-AAAA-MM-DD.db`), substituído por cópias mais novas do mesmo dia. Ficam os 7 mais recentes.
- A segunda cópia é uma réplica da primeira em outra pasta. Se falhar, a primeira continua válida, e o sistema tenta de novo a cada hora.
- Com senha, cada arquivo da segunda cópia termina em `.bancada` e usa AES-256-GCM, com chave derivada por scrypt e sal gravado no arquivo. O banco guarda o sal e a chave, nunca a senha: por isso, este computador restaura sem perguntar. Trocar a senha regrava as cópias da pasta.
- Ao escolher uma pasta que já tem a cópia do dia, feita por outro computador, ela é renomeada para `bancada-ja-estava-aqui-…` em vez de substituída.
- A restauração confere a integridade, recusa cópias de versões mais novas, aplica as migrações que faltam, guarda os dados atuais e só então troca o conteúdo. As opções deste computador (rede e segunda cópia) são mantidas, e todas as sessões são encerradas.

## Interface

- `useGet` busca dados e `useAction` executa uma ação por vez, guardando o erro. Os erros de campo aparecem ao lado do campo.
- Datas e valores passam pelas funções de `src/lib.ts`. `parseMoney` aceita os formatos usados no Brasil.
- As cores e medidas ficam em variáveis no início de `src/styles.css`. `--primary`, `--primary-dark`, `--primary-soft`, `--bg` e `--line` são calculadas por `themeColors` a partir de `shop.theme_color`. Use sempre as variáveis, e deixe vermelho, verde e amarelo de aviso fixos, porque têm significado.
- `themeColors` escurece a cor até o texto branco ter contraste de pelo menos 5,5:1. Os testes conferem as cores prontas e casos extremos.
- `toast`, ou o segundo argumento de `run`, mostra o aviso de sucesso.
- Abaixo de 48rem, o menu vira uma barra no pé da tela com **Mais**, e as tabelas viram blocos.

## Testes

`npm test` usa o executor do próprio Node. As rotas são testadas de ponta a ponta com um banco em memória, sem simulações.

| Arquivo | Cobre |
|---|---|
| `tests/api.test.ts` | Acesso, orçamento, página do cliente, busca e fotos |
| `tests/management.test.ts` | Estoque, pagamentos, caixa, garantia, relatórios, backup e migração |
| `tests/features.test.ts` | Pix, taxa, verificação e acesso pela rede |
| `tests/counter.test.ts` | Vendas, despesas, serviços, senha, assinaturas, painel e restauração |
| `tests/shop.test.ts` | Recuperação de senha, espera de peça, saldos, comissão, códigos, mensagens e planilha |
| `tests/office.test.ts` | Taxa do cartão, pagamento dividido, clientes repetidos, nota, contagem, contas, esquecidos, registro de mudanças e cores |
| `tests/growth.test.ts` | Cliente e garantia na venda, trocas, permissões, validade, lista de compras, agenda, usados, lucro por item e cópia com senha |
| `tests/credit.test.ts` | Opções, taxa por parcelas, venda a prazo, reserva, comissões, verificação na saída, metas, busca e fila de avisos |
| `tests/outside.test.ts` | Desconto, sangria, outra oficina, reservas, peças com defeito, orçamento rápido, faturas, etiquetas, tempo, garantia e desfazer importação |
| `tests/bench.test.ts` | Compatibilidade, reajuste, listas de verificação, logo, lugar, quadro, laudo, garantias, horários e origem |
| `tests/data.test.ts` | Planilhas, privacidade e migração do banco |
| `tests/lib.test.ts` | Funções da interface |

O GitHub roda a compilação e os testes a cada envio, no Windows e no Linux.

As telas, a janela e o instalador não têm teste automático. Confira-os à mão antes de publicar.

## Publicar uma versão

1. Aumente `version` em `package.json` e rode `npm install` para atualizar o `package-lock.json`.
2. Rode `npm test`.
3. Rode `npm run instalador`.
4. Teste o instalador sobre uma versão anterior, com dados: atualizar, abrir, fechar e desinstalar.
5. Entregue `release/Bancada-Instalador.exe`.

O executável não tem assinatura digital, então o SmartScreen pode mostrar um aviso.

## Hospedar

O servidor roda em qualquer sistema com Node.js 24: use `npm run build` e `npm start`.

1. Coloque-o atrás de um proxy com HTTPS que envie `X-Forwarded-Proto`.
2. Defina `HOST=127.0.0.1`, se o proxy estiver na mesma máquina, e `TZ=America/Sao_Paulo`.
3. Crie o administrador **antes** de abrir o acesso: a primeira pessoa a entrar vira administradora.
4. Informe o endereço público em **Ajustes**. Os links dos clientes passam a usá-lo.
5. Guarde `DB_PATH` e `BACKUP_DIR` em um disco permanente.

Cada instalação atende uma loja. Para várias, rode uma instância por loja, cada uma com seu banco e sua porta.

## Limites conhecidos

- Uma loja por instalação.
- Sem nota fiscal, cobrança de cartão ou confirmação automática de Pix.
- Sem recuperação de senha quando o único administrador perde também o código.
- Sem exclusão de ordens pela tela. Um cliente pode ter os dados apagados, mas a linha continua no banco.
- O laudo é um só por ordem, e alterar não guarda a versão anterior.
- A agenda não impede dois horários iguais, só mostra quem já está marcado.
- A venda a prazo não calcula juros nem multa.
- O crédito dado pelo fornecedor é só um registro: não abate a próxima nota nem entra no caixa.
- Fatura de empresa reúne ordens, não vendas de balcão.
- A importação não lê `.xls`, fórmulas sem valor gravado nem mais de 5.000 linhas por vez.
- O aviso no WhatsApp é contado quando a conversa é aberta, não quando a mensagem é enviada.
- Sem atualização automática.
- O IMEI de aparelhos usados não é consultado.
- O nome digitado na aprovação e a assinatura na tela são registros simples, sem certificado digital.
- O programa instalado exige Windows 10 ou 11 de 64 bits.
