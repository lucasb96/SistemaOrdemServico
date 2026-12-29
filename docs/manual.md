# Manual do Bancada

Para quem trabalha na loja: atendimento, técnicos e administração. Vale para a versão 0.5.0. As imagens usam dados fictícios.

- [Primeiros passos](#primeiros-passos)
- [Quem pode fazer o quê](#quem-pode-fazer-o-quê)
- [Do recebimento à entrega](#do-recebimento-à-entrega)
- [O que o cliente vê](#o-que-o-cliente-vê)
- [Painel do dia](#painel-do-dia)
- [A receber](#a-receber)
- [Aparelhos esquecidos](#aparelhos-esquecidos)
- [Contas a pagar](#contas-a-pagar)
- [Clientes repetidos](#clientes-repetidos)
- [Venda de balcão](#venda-de-balcão)
- [Estoque](#estoque)
- [Serviços prontos](#serviços-prontos)
- [Caixa e despesas](#caixa-e-despesas)
- [Relatórios](#relatórios)
- [Funcionários e comissão](#funcionários-e-comissão)
- [Mensagens do WhatsApp](#mensagens-do-whatsapp)
- [Cor do sistema](#cor-do-sistema)
- [Registro de mudanças](#registro-de-mudanças)
- [Celulares e etiquetas](#celulares-e-etiquetas)
- [Backup e restauração](#backup-e-restauração)
- [Problemas comuns](#problemas-comuns)

## Primeiros passos

### Instalar

1. Abra `Bancada-Instalador.exe` e confirme a instalação. O Windows pode mostrar um aviso, porque o instalador não tem assinatura digital.
2. O Bancada abre sozinho e cria atalhos na área de trabalho e no menu Iniciar.
3. Crie a conta de administrador. A primeira conta criada tem acesso total.

### Guardar o código de recuperação

Em **Ajustes > Segurança**, digite sua senha, clique em **Gerar código** e imprima. O código aparece uma vez só.

Se esquecer a senha, clique em **Esqueci a senha** na tela de entrada e informe e-mail, código e senha nova. O código vale uma vez, então gere outro depois de usar. Quem tiver o papel consegue entrar como administrador: guarde-o fora do balcão.

Cada administrador tem o próprio código. Técnicos que esquecem a senha pedem uma nova a um administrador.

### Preencher os Ajustes

Antes de receber o primeiro aparelho, abra **Ajustes** e preencha as seções **Loja** e **Cobrança**:

| Campo | Para que serve |
|---|---|
| Nome, telefone e endereço | Aparecem na ordem impressa e na página do cliente |
| Garantia em dias | Calculada a partir da entrega. Use 0 para não dar garantia |
| Taxa da maquininha | Percentual que a operadora desconta no débito e no crédito. Sai do lucro nos relatórios |
| Taxa de diagnóstico | Valor sugerido em cada nova ordem. Use 0,00 para não cobrar |
| Chave Pix e cidade | Geram o QR Code de pagamento. A cidade é exigida pelo padrão do Pix |
| Comissão calculada sobre | O total da ordem ou só a mão de obra. Veja [Funcionários e comissão](#funcionários-e-comissão) |
| Condições impressas na ordem | Texto que o cliente lê e assina |
| Endereço do sistema na internet | Só depois de hospedar o sistema. Deixe vazio por enquanto |

Depois, escolha a pasta da [segunda cópia do backup](#backup-e-restauração).

### Abrir, fechar e usar em tela cheia

O sistema abre em tela cheia. Os botões de minimizar, sair da tela cheia e fechar ficam no fim do menu. As teclas **F11** (tela cheia) e **Alt+F4** (fechar) também funcionam.

Ao fechar, o Bancada faz um último backup e desliga. Os celulares da loja perdem o acesso até ele ser aberto de novo.

## Quem pode fazer o quê

| Área | Técnico | Administrador |
|---|:---:|:---:|
| Painel, ordens, clientes e vendas | Sim | Sim |
| A receber, estoque e serviços prontos | Sim | Sim |
| Receber, devolver e estornar pagamentos | Sim | Sim |
| Trocar a própria senha | Sim | Sim |
| Excluir foto de ordem encerrada | Não | Sim |
| Aparelhos esquecidos, nota do fornecedor e contagem de estoque | Sim | Sim |
| Contas a pagar, caixa, despesas, relatórios e planilha | Não | Sim |
| Juntar cadastros de clientes | Não | Sim |
| Funcionários | Não | Sim |
| Dados da loja, cor, mensagens, acesso pela rede, backup e registro de mudanças | Não | Sim |

## Do recebimento à entrega

### 1. Abrir a ordem

![Tela de nova ordem](imagens/nova-ordem.png)

Clique em **Nova ordem** e preencha:

- **Cliente:** digite o nome. Se ele já tiver cadastro, aparece na lista logo abaixo. Se não, informe o telefone com DDD e o cadastro é feito junto com a ordem. Se o telefone já for de alguém, o sistema pergunta se é a mesma pessoa.
- **Aparelho:** tipo e defeito relatado são obrigatórios. Anote riscos e trincas em **Estado do aparelho**. Ao digitar o **número de série ou IMEI**, o sistema mostra se o aparelho já passou pela loja, os consertos anteriores e se ainda há garantia.
- **Senha do aparelho:** PIN, senha ou desenho. Só a equipe vê, e ela é apagada quando a ordem é entregue ou cancelada.
- **Verificação na entrada:** teste tela, câmera, som, botões e carregamento na frente do cliente. Marque **Não testado** quando o aparelho não ligar.
- **Taxa de diagnóstico:** confira o valor e avise o cliente antes de ficar com o aparelho.
- **Fotos da entrada:** até 10. O cliente também as vê.

### 2. Colher a assinatura e colar a etiqueta

![Tela da ordem](imagens/ordem.png)

Na ordem aberta:

- **Assinaturas do cliente > Assinar** mostra um resumo e um quadro para assinar com o dedo ou com o mouse. A assinatura sai na ordem impressa.
- **Etiqueta** imprime o número, o aparelho e o QR Code para colar no aparelho. Veja [Celulares e etiquetas](#celulares-e-etiquetas).
- **Imprimir** gera a ordem completa, que também pode ser salva em PDF.

<img src="imagens/assinar.png" alt="Tela de assinatura no celular" width="260">

### 3. Montar o orçamento

1. Em **Aparelho e diagnóstico**, clique em **Editar** e escreva o diagnóstico. O cliente lê esse texto junto com o orçamento.
2. Em **Orçamento**, adicione os itens. **Serviço pronto** traz o serviço e a peça com os preços cadastrados. **Peça do estoque** traz só a peça.
3. **Salvar rascunho** guarda sem mostrar ao cliente. **Liberar para aprovação** mostra o orçamento e trava os itens.

Para mudar um orçamento já liberado, use **Reabrir orçamento**. O cliente precisa aprovar de novo.

### 4. Registrar a resposta

Se o cliente responder pelo link, a ordem muda sozinha. Se responder por telefone ou no balcão, use **Cliente aprovou** ou **Cliente recusou**.

| Resposta | O que é cobrado | O que acontece |
|---|---|---|
| Aprovado | O total do orçamento | Pode seguir para o conserto |
| Recusado | Só a taxa de diagnóstico | O conserto fica bloqueado, e a entrega não gera garantia |

Depois que o cliente vê o orçamento, a taxa só pode diminuir. Para dispensá-la, use **Taxa de diagnóstico > Alterar > Não cobrar**.

### 5. Consertar

O quadro **Situação** mostra em que ponto a ordem está e destaca o próximo passo em um botão. As outras situações ficam em **Mudar para**.

Use **Iniciar conserto**. Nesse momento, as peças do orçamento saem do estoque. Se faltar alguma, o sistema avisa e não muda a situação. Se a ordem for cancelada ou o orçamento for reaberto, as peças voltam.

| Situação | Quando usar |
|---|---|
| Recebido | O aparelho chegou |
| Em análise | O técnico está procurando o defeito |
| Aguardando aprovação | Automática, ao liberar o orçamento |
| Orçamento aprovado ou recusado | Automática, com a resposta do cliente |
| Aguardando peça | O conserto depende de uma peça que ainda vai chegar |
| Em conserto | O conserto começou |
| Pronto para retirada | O cliente já pode buscar |
| Entregue | O cliente levou o aparelho |
| Cancelado | O serviço não vai acontecer, e nada é cobrado |

**Esperando uma peça?** Clique em **Aguardando peça** e informe a peça, o fornecedor e a previsão de chegada. A ordem sai das atrasadas e vai para um grupo próprio no Painel, com o motivo da espera. O cliente vê que a ordem aguarda uma peça, mas não o nome dela, o fornecedor nem a data.

### 6. Receber o pagamento

Em **Pagamentos**, informe o valor e a forma. Dá para receber um sinal e o restante depois, mas não mais do que o saldo.

Para Pix, abra **Mostrar Pix para o cliente pagar aqui**. O QR Code já vem com o valor. **O sistema não é avisado pelo banco:** confira o recebimento no aplicativo do banco e só então registre o pagamento.

- **Estornar** corrige um lançamento errado. Só funciona no mesmo dia, com o caixa aberto.
- **Registrar devolução** é para quando o dinheiro volta de verdade para o cliente.

### 7. Entregar

1. Use **Marcar como pronto** e depois **Avisar no WhatsApp**. A mensagem vem escrita, e você confere e envia.
2. Na retirada, colha a assinatura de **Retirada**.
3. Use **Registrar entrega**. Se faltar receber algo, o sistema pergunta antes, e a ordem passa a aparecer em [A receber](#a-receber).
4. Alguns dias depois, use **Pedir avaliação** na ordem para o contato de pós-venda.

A garantia começa na entrega. Se o aparelho voltar dentro do prazo, abra a ordem original e use **Acionar garantia**. O sistema cria uma nova ordem ligada à primeira.

### Encontrar uma ordem

![Lista de ordens](ordens.png)

Em **Ordens**, busque por número, cliente, marca, modelo, número de série ou telefone (pelo menos 4 dígitos). Os botões acima da lista filtram por situação, e **Só as minhas** mostra as ordens em que você é o responsável.

## O que o cliente vê

<img src="acompanhar.png" alt="Página de acompanhamento no celular" width="260">

Cada ordem tem um link próprio, que o cliente abre sem criar conta. Ele mostra o andamento, o orçamento, o Pix, a verificação de entrada, as fotos e as anotações marcadas com **Mostrar ao cliente**. O cliente pode aprovar ou recusar o orçamento por ali.

O link **não** mostra a senha do aparelho, o número de série, o telefone, o sobrenome nem as anotações internas.

> Enquanto o sistema não estiver hospedado na internet, o link só abre na loja. Por isso, a mensagem do WhatsApp vai sem ele.

## Painel do dia

![Painel do dia](imagens/painel.png)

É a tela inicial. Os números do alto resumem o dia, e cada um abre a lista correspondente. Abaixo, aparece só o que pede atenção:

- **Atrasadas:** passaram da previsão e ainda não estão prontas.
- **Para entregar hoje:** a previsão é para hoje.
- **Orçamentos sem resposta:** enviados há 2 dias ou mais.
- **Prontas para retirada:** as mais antigas primeiro.
- **Aguardando peça:** com a peça, o fornecedor e a previsão de chegada. A data fica em vermelho quando já passou.
- **Esquecidas:** aparelhos prontos há 30 dias ou mais.
- **A receber:** total que os clientes devem por aparelhos já entregues.
- **A pagar:** contas vencidas ou que vencem em até 3 dias. Só administradores veem.
- **Peças para repor:** chegaram à quantidade de aviso.

O botão **Avisar** abre o WhatsApp do cliente com a mensagem pronta.

## A receber

![A receber](imagens/receber.png)

Lista os aparelhos já entregues com saldo em aberto, dos mais antigos para os mais novos. **Cobrar** abre o WhatsApp com o valor na mensagem. Para registrar o pagamento, abra a ordem.

Se um cliente pagou mais do que devia, como o sinal de uma ordem cancelada, ele aparece em **A devolver aos clientes**.

## Aparelhos esquecidos

![Aparelhos esquecidos](imagens/esquecidos.png)

Lista os aparelhos prontos há 30, 60 e 90 dias que ninguém buscou. Abra pelo Painel ou pelo botão em **Ordens**.

**Avisar** abre o WhatsApp com uma mensagem própria, que diz há quantos dias o aparelho está pronto. O sistema anota no histórico da ordem que a conversa foi aberta, com data e nome de quem abriu. Ele não tem como saber se a mensagem foi enviada.

## Contas a pagar

![Contas a pagar](imagens/contas.png)

Só para administradores. Cadastre aluguel, luz, internet e fornecedores com o vencimento.

- **Repetir todo mês** cria a próxima conta sozinha quando a atual é paga. Uma conta do dia 31 vence no último dia dos meses mais curtos.
- **Pagar** pede o valor e a forma e lança a despesa no caixa de hoje. Não lance de novo no Caixa.
- **Pagou por engano?** Cancele a despesa no Caixa do dia. A conta volta a ficar em aberto.

## Clientes repetidos

O sistema reconhece o mesmo telefone mesmo escrito de outro jeito, com ou sem +55 e o nono dígito. Quando há cadastros com telefone igual, administradores veem **Telefones repetidos** em **Clientes**.

Escolha o cadastro que fica e clique em **Juntar ao que fica** no outro. As ordens passam para o que fica, e os dados que só o outro tinha também. **Isso não pode ser desfeito**, então confira se é mesmo a mesma pessoa: famílias costumam dividir o telefone.

## Venda de balcão

![Venda de balcão](imagens/vendas.png)

Para vender capinha, película ou carregador sem abrir ordem:

1. Passe o leitor no código de barras, escolha um **Produto do estoque** ou adicione um **Item avulso**.
2. Ajuste a quantidade e o preço. Para dar desconto, mude o preço.
3. Escolha a forma de pagamento. No Pix, o QR Code aparece na hora. Se o cliente pagar de duas formas ou mais, use **Dividir pagamento** e informe o valor de cada uma.
4. Clique em **Registrar venda**. O estoque baixa e o valor entra no caixa.

Uma venda errada pode ser cancelada no mesmo dia, com o caixa aberto, e os produtos voltam ao estoque. Depois disso, registre a devolução do dinheiro como despesa no Caixa e a entrada do produto no Estoque.

## Estoque

![Estoque](imagens/estoque.png)

Cadastre tanto as peças de conserto quanto os produtos do balcão. Em **Abrir**, você edita preços, dá entrada ou saída com o motivo e vê o histórico do item.

- **Avisar quando chegar a** define quando o item aparece como **Repor**.
- **Custo** é usado no lucro. Mudar o custo não altera ordens e vendas já registradas.
- **Tirar de uso** esconde o item das listas de escolha sem apagar o histórico.

### Leitor de código de barras

Serve qualquer leitor USB que funcione como teclado e tecle Enter no fim, que é o ajuste comum de fábrica. Sem leitor, digite o código e tecle Enter.

Para preparar, abra cada peça, clique em **Código** e passe o leitor. Duas peças em uso não podem ter o mesmo código.

Quando chegar uma compra:

![Entrada de peças](imagens/entrada.png)

1. Clique em **Dar entrada** e leia as peças. Cada leitura soma uma unidade, e a quantidade também pode ser digitada.
2. Se um código não existir, o sistema oferece cadastrar a peça com ele.
3. Confira e clique em **Registrar entrada**.
4. Registre o gasto no Caixa como **Compra de peças**, ou em **Contas a pagar** se for a prazo.

### Importar a nota do fornecedor

![Importar nota](imagens/nota.png)

1. Peça ao fornecedor o arquivo **XML** da nota (NF-e). O PDF não serve.
2. Em **Peças**, clique em **Importar nota** e escolha o arquivo.
3. Confira cada linha. O sistema encontra a peça pelo código de barras ou pelo nome. Se errar, escolha outra ou **Cadastrar como peça nova**. Desmarque o que não vai para o estoque.
4. Para as peças novas, informe a margem e clique em **Calcular preços**, ou digite os preços.
5. Clique em **Dar entrada**.

O custo já soma frete, IPI e substituição tributária. Se a nota tiver parcelas, um administrador pode lançá-las em **Contas a pagar** na mesma hora. A mesma nota não entra duas vezes.

### Contar o estoque

![Contagem de estoque](imagens/contagem.png)

1. Em **Peças**, clique em **Contar**.
2. Leia tudo o que há na prateleira. Cada leitura soma uma unidade, e a quantidade também pode ser digitada.
3. Confira as diferenças e o valor delas. Nada mudou no estoque até aqui.
4. Clique em **Ajustar o estoque**. Peças que não estão na lista ficam como estavam.

A contagem fica guardada neste computador até ser concluída, então dá para parar e continuar depois. Se uma peça for vendida no meio, o sistema pede para contá-la de novo.

## Serviços prontos

![Serviços](imagens/servicos.png)

Cadastre os consertos mais comuns, como "Troca de tela iPhone 13", com o preço da mão de obra e, se quiser, a peça usada. No orçamento, um clique traz os dois. O preço da peça é sempre o que está no Estoque.

## Caixa e despesas

![Caixa](imagens/caixa.png)

Só para administradores. Mostra, por dia, o que entrou das ordens e das vendas e o que saiu em despesas.

**Despesas** têm cinco tipos: compra de peças, aluguel e contas, salários e comissões, retirada do dono e outras.

Para **fechar o caixa** no fim do dia:

1. Informe o troco inicial e conte o dinheiro da gaveta.
2. O sistema compara com o esperado e mostra se sobrou ou faltou.
3. Depois de fechado, o dia não aceita novos pagamentos, vendas ou despesas. **Reabrir caixa** desfaz o fechamento e apaga a contagem.

### Planilha para o contador

**Exportar para Excel**, no Caixa, baixa a planilha daquele dia. Nos Relatórios, a do período escolhido. O arquivo vai para a pasta Downloads do Windows. Ela tem cinco abas: resumo, caixa, vendas, ordens entregues e fechamentos. Lançamentos estornados e cancelados ficam de fora, para as somas baterem.

A planilha traz nome e CPF ou CNPJ dos clientes. Envie só a quem precisa.

## Relatórios

![Relatórios](imagens/relatorios.png)

Só para administradores. Escolha o período no alto da tela.

| Quadro | Como é calculado |
|---|---|
| **Lucro do período** | Ordens entregues, taxas de diagnóstico e vendas, menos o custo das peças usadas, a taxa da maquininha e as despesas da loja |
| **Dinheiro que entrou e saiu** | Tudo o que foi recebido, menos a taxa da maquininha e todas as despesas |

Os dois números são diferentes de propósito. No lucro, a compra de peças não entra, porque a peça conta pelo custo quando é usada ou vendida. A retirada do dono também não, porque é uso do lucro. Já um sinal recebido hoje aparece no dinheiro que entrou, mas só vira lucro quando a ordem é entregue.

A taxa da maquininha é gravada em cada recebimento com cartão. Mudar o percentual só vale para os próximos.

O relatório também mostra recebimentos por forma, orçamentos aprovados e recusados, tempo médio até a entrega, garantias acionadas e, por técnico, as entregas e a comissão.

## Funcionários e comissão

![Funcionários](imagens/funcionarios.png)

Só para administradores. Cadastre cada pessoa com o próprio e-mail, para o histórico mostrar quem fez o quê. **Tirar acesso** encerra as sessões da pessoa na hora e mantém o histórico dela.

**Comissão em %** é calculada sobre as ordens entregues em que a pessoa é a responsável. Em **Ajustes > Cobrança**, escolha se a base é o total da ordem ou só a mão de obra.

- O valor é gravado na entrega. Mudar o percentual ou a base só vale para as próximas.
- Ela conta na entrega, mesmo que o cliente ainda não tenha pago.
- Orçamento recusado não gera comissão, nem sobre a taxa de diagnóstico.
- O total por técnico está em **Relatórios**. Ao pagar, registre no Caixa como **Salários e comissões**. Só então ela sai do lucro.

## Mensagens do WhatsApp

Em **Ajustes > Mensagens**, mude os textos do jeito da sua loja. As palavras entre chaves são trocadas pelos dados da ordem:

| Palavra | Vira |
|---|---|
| `{cliente}` | Primeiro nome do cliente |
| `{loja}` | Nome da loja |
| `{ordem}` | Número da ordem |
| `{aparelho}` | Marca e modelo |
| `{valor}` | Valor em aberto. Só no texto de cobrança |
| `{dias}` | Há quantos dias o aparelho está pronto. Só no texto de aparelho esquecido |

Em **Link para avaliar a loja**, cole o endereço de avaliação do Google, que vai no fim da mensagem de pós-venda. Para desfazer uma mudança, use **Voltar ao texto original**.

## Cor do sistema

![Escolha da cor](imagens/aparencia.png)

Em **Ajustes > Aparência**, escolha uma das cores prontas ou use a da sua marca em **Outra cor**. A tela muda na hora para você ver como fica, e só vale para todos depois de **Salvar cor**. A página do cliente usa a mesma cor.

Se a cor for clara demais, o sistema usa um tom mais escuro dela, para os textos continuarem legíveis. A ordem impressa, a etiqueta e o QR Code continuam em preto e branco.

## Registro de mudanças

Em **Ajustes > Mudanças**, administradores veem quem mudou preços, custos, percentuais, estoque contado, acessos e ajustes, com o valor de antes e o de depois. Também ficam ali vendas e despesas canceladas, fechamentos de caixa e cadastros juntados. O registro começa na versão 0.5.0 e não pode ser apagado pelo sistema.

## Celulares e etiquetas

Com o acesso ligado, os celulares da equipe abrem o sistema para tirar fotos, colher assinaturas e ler etiquetas.

1. Em **Ajustes > Celulares**, clique em **Ligar acesso**. Se o Windows perguntar, permita em redes privadas.
2. Leia o QR Code que aparece com a câmera do celular, no mesmo Wi-Fi, e entre com seu e-mail e senha.
3. No roteador, reserve o endereço deste computador. Se ele mudar, as etiquetas já impressas deixam de abrir.

> Use só no Wi-Fi da equipe, nunca no dos clientes. A conexão dentro da loja não é criptografada.

Ao imprimir a etiqueta, escolha 60 × 40 mm, 50 × 30 mm ou folha comum. Sem o acesso ligado, ela sai sem QR Code. O QR Code abre a área interna e pede login, então o cliente não consegue usá-lo.

## Backup e restauração

O sistema faz uma cópia por dia e outra ao fechar, e guarda as dos últimos 7 dias em que foi usado.

**Segunda cópia:** essas cópias ficam no mesmo computador. Em **Ajustes > Backup**, escolha também um pendrive ou uma pasta do OneDrive ou Google Drive. Se o pendrive estiver desconectado, o sistema avisa ali e tenta de novo mais tarde. Os arquivos contêm dados dos clientes, então use um lugar só seu.

**Restaurar:** escolha a cópia em **Ajustes > Backup > Restaurar**. Todos os dados voltam ao que eram naquele dia, e todos precisam entrar de novo. Antes da troca, os dados atuais são guardados como "Dados de antes da restauração", para dar para voltar atrás.

**Trocar de computador:** instale o Bancada no novo, crie uma conta provisória, escolha em **Segunda cópia** a pasta onde estão os backups e restaure o mais recente. Depois, entre com a conta de sempre.

A senha de um aparelho já entregue pode continuar nas cópias antigas até elas serem substituídas.

## Problemas comuns

| O que acontece | O que fazer |
|---|---|
| "O Bancada está aberto" ao atualizar | Feche a janela do Bancada e abra o instalador de novo |
| "A porta 4180 já está em uso" | Outro programa usa a mesma porta. Reinicie o computador. Se continuar, chame o suporte |
| Pede para instalar o WebView2 | Instale pela página que o programa abre e abra o Bancada de novo |
| O celular não abre o sistema | Confira se o Bancada está aberto, se o acesso está ligado em Ajustes, se o Wi-Fi é o mesmo e se o Windows permitiu o acesso |
| A etiqueta antiga não abre mais | O endereço do computador mudou. Busque a ordem pelo número e reserve o endereço no roteador |
| O Pix não aparece | Falta a chave em Ajustes, a ordem não tem saldo ou, no link do cliente, o orçamento ainda não foi respondido |
| "Estoque insuficiente" | Dê entrada da peça em Estoque ou retire-a do orçamento |
| Não consigo registrar pagamento | O caixa de hoje foi fechado, o valor passa do saldo ou o orçamento ainda não foi salvo |
| Esqueci a senha | Administrador: use o [código de recuperação](#guardar-o-código-de-recuperação). Técnico: peça uma senha nova a um administrador |
| "Este telefone já está no cadastro" | Use o cadastro que aparece ou marque que é outra pessoa com o mesmo telefone |
| A nota não é aceita | O arquivo precisa ser o XML da NF-e, não o PDF nem o de uma nota de serviço |
| O leitor não faz nada | Clique no campo **Código de barras** antes de ler. Se o código aparecer mas nada acontecer, configure o leitor para teclar Enter no fim |
| "Muitas tentativas" ao entrar | Aguarde 15 minutos |
| Não consigo fazer a segunda cópia | Conecte o pendrive ou confira se a pasta ainda existe |

Se o programa não abrir, os detalhes ficam em `%LOCALAPPDATA%\Bancada\bancada.log`. Envie esse arquivo ao suporte.
