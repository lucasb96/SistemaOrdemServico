# Bancada

[![Testes](../../actions/workflows/testes.yml/badge.svg)](../../actions/workflows/testes.yml)

Ordem de serviço para assistências técnicas de celular, informática e eletrônicos. A loja registra o aparelho e monta o orçamento; o cliente acompanha e aprova por um link, sem criar conta.

![Lista de ordens de serviço](docs/ordens.png)

<img src="docs/acompanhar.png" alt="Página de acompanhamento no celular" width="300">

**Documentação:** [manual de uso](docs/manual.md) e [documentação técnica](docs/tecnica.md).

## O que faz

- Busca geral com Ctrl+K: ordem, cliente, venda, peça ou IMEI em um campo só
- Fila de avisos, com quem precisa de uma mensagem hoje
- Painel do dia: atrasos, orçamentos sem resposta, aparelhos para retirar, valores a receber e peças em falta
- Ordens com número, situação, previsão de entrega e aviso de atraso
- Quadro das ordens por etapa, com arrastar e soltar
- Orçamento com peças e serviços, travado depois de liberado para o cliente
- Opções no orçamento: o cliente escolhe entre alternativas, como peça original ou compatível, e tira o que não quiser
- Link de acompanhamento, com aprovação ou recusa do orçamento
- Desconto à parte, em reais ou percentual, com limite por funcionário e total no relatório
- Orçamento rápido, para quem só perguntou o preço, com lembrete e abertura da ordem em um clique
- Situação própria para quem espera peça, com fornecedor e previsão de chegada
- Mensagens prontas para o WhatsApp, com textos que a loja pode mudar e pedido de avaliação no pós-venda
- Aparelho em outra oficina, com prazo, custo no lucro e pagamento pelo caixa
- Aparelho reserva emprestado ao cliente, com termo assinado e aviso de devolução
- Histórico com anotações internas ou visíveis ao cliente
- Técnico responsável por ordem e filtro "Só as minhas"
- Pix com QR Code e copia e cola, já com o valor, no link do cliente e no balcão
- Taxa de diagnóstico cobrada quando o orçamento é recusado, avisada ao cliente antes
- Pagamentos com sinal, devolução e estorno; fechamento de caixa por dia
- Venda a prazo, com parcelas, vencimentos e cobrança pelo WhatsApp
- Lista de clientes que levaram o aparelho e ainda devem
- Fatura para empresas, com várias ordens em um só pagamento
- Sangria e reforço da gaveta, sem contar como despesa
- Leitor de código de barras na venda e na entrada de estoque
- Venda de balcão, com pagamento dividido, cliente, garantia, baixa no estoque e entrada no caixa
- Recibo de vendas e pagamentos em bobina de 80 ou 58 mm, folha A4 ou WhatsApp
- Troca e devolução, com crédito para outro produto ou dinheiro de volta
- Compra e revenda de aparelhos usados, com declaração do vendedor, gastos e lucro de cada um
- Agenda da bancada por técnico e dia, com horários marcados na loja e visitas ao cliente
- Lugar em que cada aparelho está guardado, com busca
- Validade do orçamento, com aviso e renovação
- Lista de compras por fornecedor, com o pedido pronto para o WhatsApp
- Entrada de estoque pelo XML da nota do fornecedor, com custo real e parcelas
- Contagem de estoque com o leitor, mostrando as diferenças antes de ajustar
- Contas a pagar, com repetição mensal e aviso antes do vencimento
- Taxa da maquininha por número de parcelas, descontada do lucro
- Metas do mês e comparação com o mês anterior
- Despesas no caixa e lucro do período nos relatórios
- Serviços com preço pronto, que já trazem a peça para o orçamento
- Estoque de peças, com baixa quando o conserto começa e aviso de reposição
- Peças separadas para as ordens aprovadas, sem risco de sair em outra venda
- Peças com defeito a acertar com o fornecedor, com troca ou crédito
- Peças compatíveis por modelo, que aparecem primeiro na ordem do aparelho
- Reajuste de vários preços de uma vez, pelo preço ou pelo custo
- Etiquetas de produto com código de barras, em rolo ou folha A4
- Importação de clientes e peças de uma planilha, que pode ser desfeita
- Garantia calculada na entrega, com nova ordem ligada à original e consulta das que valem e das que vão vencer
- Relatórios de recebimentos, entregas, custo de peças e comissão por técnico
- Tempo de conserto por etapa e prazo para prometer por tipo de aparelho
- Custo dos retornos em garantia por técnico, peça e fornecedor
- Pagamento de comissões por período, com demonstrativo para assinar
- Origem dos clientes, com o valor que cada divulgação trouxe
- Serviços, peças e marcas que dão mais lucro, e peças paradas no estoque
- Planilha do Excel com caixa, vendas, entregas e fechamentos do período
- Backup automático diário, segunda cópia em outra pasta, com senha, e restauração pela tela
- Senha do aparelho, visível só para a equipe e apagada na entrega
- Assinatura do cliente na tela, na entrada e na retirada
- Verificação na entrada e na saída, lado a lado, com a lista de testes de cada tipo de aparelho
- Laudo técnico e termo de garantia, com a logo da loja
- Textos prontos para defeito, estado, diagnóstico e laudo
- Etiqueta com QR Code, que abre a ordem na câmera do celular
- Impressão da ordem, com condições e assinaturas
- Fotos do aparelho na entrada e na saída, visíveis ao cliente no link
- Aviso de telefone já cadastrado e junção de cadastros repetidos
- Histórico do aparelho pelo IMEI ou número de série, com a garantia
- Lista de aparelhos prontos há 30, 60 e 90 dias que ninguém buscou
- Cadastro de funcionários, com acesso de administrador, técnico ou atendente e permissões por pessoa
- Cópia ou exclusão dos dados de um cliente que pedir, como manda a LGPD
- Registro de quem mudou preços, percentuais e ajustes
- Cor do sistema à escolha da loja, também na página do cliente
- Código de recuperação para o administrador que esquecer a senha

## Testar com dados fictícios

Requer Node.js 24 ou mais novo.

```bash
npm install
npm run build
npm run demo
```

Abra http://localhost:4181 e entre com `demo@bancada.app` e senha `demo1234`. Os dados são recriados a cada `npm run demo`.

## Instalar no Windows

Baixe o `Bancada-Instalador.exe` na página de [Releases](../../releases), abra e confirme. O Bancada ganha atalho na área de trabalho e no menu Iniciar, abre em janela própria, sem usar o navegador, e aparece em **Aplicativos instalados**, por onde também se desinstala.

- O sistema abre em tela cheia. Os botões de minimizar, sair da tela cheia e fechar ficam no fim do menu. F11 e Alt+F4 também funcionam.
- A janela usa o WebView2, que já vem no Windows 11 e na maioria dos Windows 10. Se faltar, o programa avisa e abre a página da Microsoft para instalar. Só funciona em Windows de 64 bits.
- O sistema funciona enquanto a janela está aberta. Ao fechar, ele faz um último backup e desliga.
- Para atualizar, feche o Bancada e abra o instalador novo.
- Os dados ficam em `%LOCALAPPDATA%\Bancada` e os backups na pasta do programa, em `%LOCALAPPDATA%\Programs\Bancada\backups`. Os dois continuam lá depois de atualizar ou desinstalar.
- O instalador não tem assinatura digital, então o Windows pode mostrar um aviso em outros computadores.

No primeiro acesso, crie a conta de administrador.

### Celular e etiquetas

Em **Ajustes > Celulares**, ligue o acesso pela rede da loja. O QR Code da etiqueta passa a abrir a ordem em qualquer celular do mesmo Wi-Fi, depois de entrar com e-mail e senha. Use só na rede da equipe, porque sem HTTPS a senha trafega sem proteção, e reserve o endereço do computador no roteador: se ele mudar, as etiquetas já impressas deixam de abrir.

## Rodar em um servidor

```bash
npm run build
npm start
```

Crie a conta de administrador antes de abrir o sistema para a internet, porque a primeira pessoa a acessar vira administradora.

| Variável | Padrão | Uso |
|---|---|---|
| `PORT` | `4180` (`4181` na demonstração) | Porta do servidor |
| `HOST` | opção em Ajustes | Use `0.0.0.0` para sempre aceitar outras máquinas, ou `127.0.0.1` para nunca aceitar |
| `DB_PATH` | `data/bancada.db` | Arquivo do banco de dados |
| `BACKUP_DIR` | `data/backups` | Pasta das cópias diárias |
| `TZ` | fuso do computador | Em servidor na nuvem, use `America/Sao_Paulo` para o dia do caixa virar na hora certa |

Para os clientes abrirem o link, publique o sistema atrás de um proxy com HTTPS (Caddy ou Nginx, por exemplo) que envie `X-Forwarded-Proto`, e informe o endereço em **Ajustes > Loja**.

Todos os dados, inclusive as fotos, ficam na pasta `data` (no programa instalado, `%LOCALAPPDATA%\Bancada`). Enquanto está ligado, o sistema faz uma cópia por dia em `data/backups` (no programa instalado, `%LOCALAPPDATA%\Programs\Bancada\backups`) e guarda as 7 últimas. Em **Ajustes > Backup**, escolha uma pasta para a segunda cópia, como um pendrive ou a pasta do OneDrive, e proteja-a com uma senha.

Para restaurar, use **Ajustes > Backup**. Os dados atuais são guardados antes da troca, e a senha de um aparelho já entregue pode continuar nas cópias antigas até elas saírem da lista. Se o sistema nem abrir, pare o servidor, guarde os arquivos `bancada.db`, `bancada.db-wal` e `bancada.db-shm` em outra pasta e copie o backup escolhido com o nome `bancada.db`.

## Desenvolvimento

```bash
npm install
npm run dev   # interface em http://localhost:5173, API na porta 4180
npm test
```

Os testes também rodam no GitHub a cada envio, no Windows e no Linux.

Para gerar o instalador, use `npm run instalador` no Windows de 64 bits com Node.js 26. O arquivo sai em `release/Bancada-Instalador.exe`, com tudo embutido.

React e TypeScript na interface, Hono no servidor e o SQLite embutido no Node. As regras de situação e orçamento ficam em `shared/domain.ts`; estoque, caixa e relatórios, em `server/management.ts`; a planilha, em `server/export.ts`; os textos do WhatsApp, em `shared/messages.ts`; o Pix, em `shared/pix.ts`; o instalador do Windows, em `server/desktop.ts` e `build/instalador.ts`; a janela do programa, em `build/programa/Bancada.cs`.

## Limites atuais

- Uma loja por instalação
- Não emite nota fiscal nem processa cartão. A nota do fornecedor é só lida
- O Pix não tem confirmação automática: a loja confere no banco e registra o pagamento
- O nome digitado na aprovação é um registro simples, não uma assinatura eletrônica
