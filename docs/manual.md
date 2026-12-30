# Manual do Bancada

Para quem trabalha na loja: atendimento, técnicos e administração. Vale para a versão 0.9.0. As imagens usam dados fictícios.

- [Primeiros passos](#primeiros-passos)
- [Quem pode fazer o quê](#quem-pode-fazer-o-quê)
- [Orçamento rápido](#orçamento-rápido)
- [Do recebimento à entrega](#do-recebimento-à-entrega)
- [Fora da loja](#fora-da-loja)
- [O que o cliente vê](#o-que-o-cliente-vê)
- [Busca geral](#busca-geral)
- [Painel do dia](#painel-do-dia)
- [Avisos de hoje](#avisos-de-hoje)
- [Agenda da bancada](#agenda-da-bancada)
- [Garantias](#garantias)
- [A receber](#a-receber)
- [Empresas com fatura](#empresas-com-fatura)
- [Aparelhos esquecidos](#aparelhos-esquecidos)
- [Contas a pagar](#contas-a-pagar)
- [Clientes repetidos](#clientes-repetidos)
- [Venda de balcão](#venda-de-balcão)
- [Venda a prazo](#venda-a-prazo)
- [Trocas e devoluções](#trocas-e-devoluções)
- [Aparelhos usados](#aparelhos-usados)
- [Estoque](#estoque)
- [Importar clientes e peças de uma planilha](#importar-clientes-e-peças-de-uma-planilha)
- [Lista de compras](#lista-de-compras)
- [Serviços prontos](#serviços-prontos)
- [Caixa e despesas](#caixa-e-despesas)
- [Relatórios](#relatórios)
- [Funcionários e comissão](#funcionários-e-comissão)
- [Mensagens do WhatsApp](#mensagens-do-whatsapp)
- [Pedidos do cliente sobre os próprios dados](#pedidos-do-cliente-sobre-os-próprios-dados)
- [Listas do atendimento](#listas-do-atendimento)
- [Logo e cor do sistema](#logo-e-cor-do-sistema)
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
| Garantia do conserto em dias | Calculada a partir da entrega. Use 0 para não dar garantia |
| Garantia da venda em dias | Sugerida em cada venda de balcão. Dá para mudar na hora |
| Validade do orçamento em dias | Depois desse prazo, o cliente não aprova mais pelo link. Use 0 para o orçamento não vencer |
| Taxa da maquininha | Percentual que a operadora desconta no débito e no crédito à vista. Em **Taxa do crédito parcelado**, informe a de 2x a 12x. Um campo vazio usa a taxa do número de parcelas anterior. Sai do lucro nos relatórios |
| Taxa de diagnóstico | Valor sugerido em cada nova ordem. Use 0,00 para não cobrar |
| Chave Pix e cidade | Geram o QR Code de pagamento. A cidade é exigida pelo padrão do Pix |
| Comissão calculada sobre | O total da ordem ou só a mão de obra. Veja [Funcionários e comissão](#funcionários-e-comissão) |
| Condições impressas na ordem | Texto que o cliente lê e assina |
| Condições do termo de garantia | O sistema traz um texto pronto. Leia, ajuste ao que a loja oferece e confira com quem cuida da parte jurídica |
| Endereço do sistema na internet | Só depois de hospedar o sistema. Deixe vazio por enquanto |

Coloque também a [logo da loja](#logo-e-cor-do-sistema) e ajuste as [listas do atendimento](#listas-do-atendimento). Depois, escolha a pasta da [segunda cópia do backup](#backup-e-restauração).

### Abrir, fechar e usar em tela cheia

O sistema abre em tela cheia. Os botões de minimizar, sair da tela cheia e fechar ficam no fim do menu. As teclas **F11** (tela cheia) e **Alt+F4** (fechar) também funcionam.

Ao fechar, o Bancada faz um último backup e desliga. Os celulares da loja perdem o acesso até ele ser aberto de novo.

## Quem pode fazer o quê

Há três tipos de acesso:

- **Administrador:** pode tudo.
- **Técnico:** atende, conserta e pode ser o responsável por ordens.
- **Atendente:** atende e vende, mas não aparece como responsável nem na agenda.

Técnicos e atendentes sempre podem abrir e acompanhar ordens, marcar horários, fazer laudos, consultar garantias, cadastrar clientes, vender, receber pagamentos, ver a agenda, o estoque e a lista de compras, anotar orçamentos rápidos, enviar aparelhos para outra oficina, emprestar reservas e trocar a própria senha.

O resto é marcado pessoa por pessoa, em **Funcionários**:

| Permissão | Técnico novo | Atendente novo |
|---|:---:|:---:|
| Devolver dinheiro, estornar e cancelar vendas (inclui trocas) | Não | Não |
| Dar desconto e vender abaixo do preço | Não | Sim |
| Vender a prazo e fechar faturas de empresas | Não | Não |
| Mudar preços, custos e serviços prontos (inclui o reajuste em lote) | Não | Não |
| Dar entrada, contar e ajustar o estoque (inclui peças com defeito) | Sim | Não |
| Comprar aparelhos usados | Não | Não |
| Ver e fechar o caixa, com as despesas | Não | Não |

**Desconto máximo em %** aparece para quem pode dar desconto e vale para cada ordem e cada venda. Na venda, conta tanto o desconto à parte quanto o preço reduzido. Todos começam com 100, que é sem limite: mude quem precisar. Administradores não têm limite.

Importar a nota do fornecedor exige as permissões de estoque e de preços, porque a nota muda os custos.

Só administradores veem contas a pagar, relatórios, metas, planilha, comissões, funcionários e ajustes da loja, reabrem o caixa, juntam cadastros, importam planilhas, atendem pedidos de privacidade e excluem fotos de ordens encerradas.

> Quem já era técnico antes da versão 0.6.0 continua com o que podia fazer. Confira cada pessoa em **Funcionários** e desmarque o que não quiser liberar.

## Orçamento rápido

![Orçamento rápido](imagens/orcamento-rapido.png)

Para quem só perguntou o preço, no balcão ou pelo WhatsApp, e ainda não deixou o aparelho.

1. Clique em **Anotar preço** e preencha nome, telefone, aparelho, serviço e preço. **Serviço pronto** preenche o serviço e o preço, com a peça.
2. **Enviar preço** abre o WhatsApp com a mensagem escrita.
3. Se a pessoa não voltar em 2 dias, ela aparece uma vez em [Avisos de hoje](#avisos-de-hoje).
4. Quando ela trouxer o aparelho, use **Abrir ordem**. Os dados já vêm preenchidos. Se desistir, use **Não quis** e anote o motivo.

O alto da tela mostra quantos preços passados nos últimos 90 dias viraram ordem.

## Do recebimento à entrega

### 1. Abrir a ordem

![Tela de nova ordem](imagens/nova-ordem.png)

Clique em **Nova ordem** e preencha:

- **Cliente:** digite o nome. Se ele já tiver cadastro, aparece na lista logo abaixo. Se não, informe o telefone com DDD e o cadastro é feito junto com a ordem. Se o telefone já for de alguém, o sistema pergunta se é a mesma pessoa. Em **Como conheceu a loja**, marque a resposta do cliente novo: ela alimenta o relatório [Origem dos clientes](#origem-dos-clientes).
- **Aparelho:** tipo e defeito relatado são obrigatórios. Anote riscos e trincas em **Estado do aparelho**. Ao digitar o **número de série ou IMEI**, o sistema mostra se o aparelho já passou pela loja, os consertos anteriores e se ainda há garantia. **Texto pronto** escreve as frases mais comuns por você.
- **Onde fica guardado:** a prateleira, caixa ou gaveta. Só a equipe vê. Dá para mudar depois, no quadro do aparelho, e a informação some na entrega.
- **Senha do aparelho:** PIN, senha ou desenho. Só a equipe vê, e ela é apagada quando a ordem é entregue ou cancelada.
- **Verificação na entrada:** faça os testes da lista na frente do cliente. A lista muda com o tipo de aparelho, e a loja monta a dela em [Listas do atendimento](#listas-do-atendimento). Marque **Não testado** quando o aparelho não ligar.
- **Taxa de diagnóstico:** confira o valor e avise o cliente antes de ficar com o aparelho.
- **Fotos da entrada:** até 10. O cliente também as vê.

### 2. Colher a assinatura e colar a etiqueta

![Tela da ordem](imagens/ordem.png)

Na ordem aberta:

- **Assinaturas do cliente > Assinar** mostra um resumo e um quadro para assinar com o dedo ou com o mouse. A assinatura sai na ordem impressa.
- **Etiqueta** imprime o número, o aparelho e o QR Code para colar no aparelho. Veja [Celulares e etiquetas](#celulares-e-etiquetas).
- **Imprimir** gera a ordem completa, que também pode ser salva em PDF.
- **Fazer laudo** abre o laudo técnico, para seguro, empresa ou o próprio cliente. Escreva a análise, escolha a conclusão, salve e imprima. O defeito, o diagnóstico, a verificação e, se você quiser, as fotos já entram. O laudo não aparece no link do cliente.

<img src="imagens/assinar.png" alt="Tela de assinatura no celular" width="260">

### 3. Montar o orçamento

1. Em **Aparelho e diagnóstico**, clique em **Editar** e escreva o diagnóstico. O cliente lê esse texto junto com o orçamento.
2. Em **Orçamento**, adicione os itens. **Serviço pronto** traz o serviço e a peça com os preços cadastrados. **Peça do estoque** traz só a peça.
3. **Salvar rascunho** guarda sem mostrar ao cliente. **Liberar para aprovação** mostra o orçamento e trava os itens.

Para mudar um orçamento já liberado, use **Reabrir orçamento**. O cliente precisa aprovar de novo.

**Validade:** ao liberar, o orçamento ganha um prazo, que aparece para o cliente. Depois do vencimento, o link não aceita mais a resposta e o Painel avisa. Confira os preços e use **Renovar prazo**, ou reabra o orçamento para corrigi-los. **Avisar** já traz uma mensagem própria para orçamento vencido. A loja ainda pode registrar a resposta do cliente depois do prazo.

#### Dar desconto

Depois de salvar os itens, clique em **Dar desconto** e informe em reais ou em percentual. O desconto aparece separado para o cliente, na ordem impressa e nos relatórios. O percentual acompanha o total se o cliente mudar as opções.

Depois que o cliente vê o orçamento, o desconto só pode aumentar. Se passar do seu limite, peça a um administrador.

#### Dar opções ao cliente

Abaixo de cada item, diga se o cliente pode escolher:

| Opção | O que o cliente vê |
|---|---|
| **Sempre incluído** | O item faz parte do orçamento |
| **Cliente pode tirar** | O item vem marcado, e ele pode desmarcar. Serve para película, limpeza e outros extras |
| **Uma das opções de…** | Ele escolhe uma entre as alternativas. Dê o mesmo nome a todas, como "Tela", e marque a **Sugerida** |

O total muda conforme ele escolhe, e só o que foi escolhido é cobrado, sai do estoque e conta nos relatórios. O histórico guarda a escolha e o valor aprovado. Se ele responder por telefone, marque a escolha na ordem antes de usar **Cliente aprovou**.

### 4. Registrar a resposta

Se o cliente responder pelo link, a ordem muda sozinha. Se responder por telefone ou no balcão, use **Cliente aprovou** ou **Cliente recusou**.

| Resposta | O que é cobrado | O que acontece |
|---|---|---|
| Aprovado | O total do orçamento | Pode seguir para o conserto |
| Recusado | Só a taxa de diagnóstico | O conserto fica bloqueado, e a entrega não gera garantia |

Depois que o cliente vê o orçamento, a taxa só pode diminuir. Para dispensá-la, use **Taxa de diagnóstico > Alterar > Não cobrar**.

**Peças separadas:** quando o orçamento é aprovado, as peças do estoque ficam reservadas para aquela ordem, e a tela mostra o que está separado e o que falta comprar. Se houver menos peças do que pedidos, fica com elas quem aprovou primeiro. O sistema não deixa vender uma peça reservada nem usá-la em outra ordem. Quem tem a permissão de estoque pode confirmar a venda mesmo assim.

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
- Os dois ícones ao lado de cada pagamento **imprimem o recibo** ou o **enviam pelo WhatsApp**.

### 7. Entregar

1. Use **Marcar como pronto** e depois **Avisar no WhatsApp**. A mensagem vem escrita, e você confere e envia.
2. Em **Verificar a saída**, repita os testes da entrada. Os resultados ficam lado a lado, na tela, na ordem impressa e no link do cliente. O sistema avisa se algo funcionava na entrada e agora está com defeito.
3. Na retirada, colha a assinatura de **Retirada**.
4. Use **Registrar entrega**. Se faltar receber algo, o sistema pergunta antes, e a ordem passa a aparecer em [A receber](#a-receber).
5. Alguns dias depois, a ordem aparece em [Avisos de hoje](#avisos-de-hoje) para o contato de pós-venda. Também dá para usar **Pedir avaliação** na ordem.

A garantia começa na entrega. No quadro **Garantia**, **Termo de garantia** imprime um documento com o que foi feito, a data final e as condições da loja, para o cliente levar. Se o aparelho voltar dentro do prazo, abra a ordem original e use **Acionar garantia**. O sistema cria uma nova ordem ligada à primeira.

Se foi a peça que falhou, cobre a troca do fornecedor. Veja [Fora da loja](#fora-da-loja).

### Encontrar uma ordem

![Lista de ordens](ordens.png)

Em **Ordens**, busque por número, cliente, marca, modelo, número de série ou telefone (pelo menos 4 dígitos). O lugar em que o aparelho está guardado também serve para buscar. Os botões acima da lista filtram por situação, e **Só as minhas** mostra as ordens em que você é o responsável.

#### Quadro

![Quadro de ordens](imagens/quadro.png)

**Quadro** mostra as ordens abertas em colunas, uma por etapa, com há quantos dias cada uma está ali. Arraste o cartão para mudar a situação ou, no celular, use **Mover para**. Só as colunas possíveis aceitam o cartão: uma ordem que espera a resposta do cliente, por exemplo, não sai do lugar até ele responder.

Entregar e cancelar são feitos na página da ordem, onde o sistema confere o pagamento e a verificação da saída.

## Fora da loja

![Aparelhos em outra oficina](imagens/fora.png)

Reúne tudo o que saiu e precisa voltar. Os três casos são registrados na ordem, no quadro **Fora da loja**, e acompanhados nesta tela. O cliente não vê nada disso no link.

### Outra oficina

Para serviços que a loja manda fazer fora, como reparo de placa.

1. Na ordem, clique em **Enviar para outra oficina** e informe a oficina, o serviço, o valor combinado e quando deve voltar.
2. **Perguntar** abre o WhatsApp da oficina. Se o prazo passar, o Painel avisa.
3. Quando o aparelho voltar, clique em **Voltou** e confirme o valor final.
4. **Pagar** lança a despesa no caixa de hoje. Exige a permissão do caixa. Não lance de novo no Caixa.

O custo entra no lucro quando a ordem é entregue, e não outra vez quando a oficina é paga.

### Aparelho reserva

![Aparelhos reserva](imagens/reservas.png)

Para emprestar um aparelho da loja durante o conserto.

1. Em **Fora da loja > Aparelhos reserva**, cadastre os aparelhos que a loja empresta.
2. Na ordem do cliente, use **Emprestar reserva**. Anote o estado, os acessórios e a data de devolução.
3. Em **Termo e assinatura**, o cliente assina na tela, ou imprima o termo para assinar no papel.
4. Na devolução, clique em **Devolveu** e anote como voltou.

Se a data passar, ou se o aparelho do cliente já tiver sido entregue, o empréstimo aparece em Avisos.

### Peça com defeito

Para cobrar do fornecedor a peça que veio ruim. Exige a permissão de estoque.

- **Na ordem:** escolha se a peça já foi usada no conserto ou se sai do estoque agora.
- **Na devolução de uma venda:** o produto marcado como **com defeito** entra na lista sozinho.
- **Peça da prateleira:** registre pela própria tela, em **Peças com defeito**.

**Pedir troca no WhatsApp** escreve a mensagem ao fornecedor. Quando ele responder, use **Fornecedor respondeu**: a troca devolve a peça ao estoque, e o crédito fica registrado com o valor. O crédito não entra no caixa, porque costuma ser abatido na próxima compra.

## O que o cliente vê

<img src="acompanhar.png" alt="Página de acompanhamento no celular" width="260">

Cada ordem tem um link próprio, que o cliente abre sem criar conta. Ele mostra o andamento, o orçamento, o Pix, a verificação da entrada e da saída, as fotos e as anotações marcadas com **Mostrar ao cliente**. O cliente pode escolher entre as opções, aprovar ou recusar o orçamento por ali.

O link **não** mostra a senha do aparelho, o número de série, o telefone, o sobrenome nem as anotações internas.

> Enquanto o sistema não estiver hospedado na internet, o link só abre na loja. Por isso, a mensagem do WhatsApp vai sem ele.

## Busca geral

![Busca geral](imagens/busca.png)

Tecle **Ctrl+K** em qualquer tela, ou clique em **Buscar**. Um campo só encontra ordens, clientes, vendas, peças e aparelhos usados por número, nome, telefone, produto, IMEI ou número de série. Acentos não fazem diferença. Use as setas para escolher e **Enter** para abrir.

## Painel do dia

![Painel do dia](imagens/painel.png)

É a tela inicial. Os números do alto resumem o dia, e cada um abre a lista correspondente. Abaixo, aparece só o que pede atenção:

- **Horários marcados:** clientes e visitas de hoje, e os que passaram sem resposta.
- **Atrasadas:** passaram da previsão e ainda não estão prontas.
- **Para entregar hoje:** a previsão é para hoje.
- **Orçamentos sem resposta:** enviados há 2 dias ou mais, ou já vencidos.
- **Prontas para retirada:** as mais antigas primeiro.
- **Aguardando peça:** com a peça, o fornecedor e a previsão de chegada. A data fica em vermelho quando já passou.
- **Esquecidas:** aparelhos prontos há 30 dias ou mais.
- **A receber:** total que os clientes devem por aparelhos já entregues.
- **A pagar:** contas vencidas ou que vencem em até 3 dias. Só administradores veem.
- **Fora da loja:** aparelhos em outra oficina e reservas emprestados. Fica em vermelho quando algum passou da data.
- **Peças para repor:** chegaram à quantidade de aviso.

O botão **Avisar** abre o WhatsApp do cliente com a mensagem pronta.

## Avisos de hoje

![Avisos de hoje](imagens/avisos.png)

Reúne quem precisa de uma mensagem agora. **Avisar** abre o WhatsApp com o texto pronto e tira o cliente da lista. Se você falou com ele de outro jeito, use **Já avisei**.

| Aviso | Quando aparece | Quando volta, se nada mudar |
|---|---|---|
| Horário marcado | No dia anterior e no próprio dia | Não volta, a não ser que o horário mude |
| Pronto para retirada | Assim que o aparelho fica pronto | 7 dias |
| Orçamento aguardando resposta | Assim que é liberado | 2 dias |
| Orçamento vencido | Quando o prazo acaba | 7 dias |
| Parcela de venda a prazo | No vencimento | 3 dias |
| Pagamento em aberto | No dia seguinte à entrega | 7 dias |
| Fatura de empresa | Quando a fatura é fechada, e de novo no vencimento | 7 dias |
| Aparelho reserva | Quando a data passa ou o conserto é entregue | 3 dias |
| Orçamento rápido | 2 dias depois do preço passado | Não volta |
| Aparelho esquecido na loja | Pronto há 30 dias | 7 dias |
| Pós-venda | De 3 a 15 dias depois da entrega | Não volta |

O sistema não envia nada sozinho. Ele anota que a conversa foi aberta, mas não sabe se a mensagem foi enviada.

## Agenda da bancada

![Agenda](imagens/agenda.png)

Mostra, para cada pessoa, os consertos prometidos nos próximos 7 dias. No alto ficam as ordens atrasadas, e no fim, as que não têm previsão. Ordens prontas não aparecem.

Toque em uma ordem para mudar a previsão ou o responsável. A mudança de data fica no histórico interno da ordem. **O cliente não é avisado:** combine a nova data com ele.

Ao abrir uma ordem nova, o sistema mostra quantos consertos já estão prometidos para o dia escolhido.

### Horários marcados

No alto da agenda ficam os clientes com hora combinada.

1. Clique em **Marcar horário** e escolha **O cliente vem à loja** ou **Visita ao cliente**. A visita pede o endereço. Ao escolher o dia, o sistema mostra quem já está marcado nele.
2. Um dia antes, o cliente aparece em [Avisos de hoje](#avisos-de-hoje) para o lembrete. Também dá para usar **Lembrar** na agenda.
3. Quando ele chegar, use **Abrir ordem**: os dados já vêm preenchidos. Se não precisar de ordem, use **Só atendido**. Se ele não aparecer, use **Não veio** e depois **Remarcar**.

## Garantias

![Consulta de garantias](imagens/garantias.png)

Em **Ordens > Garantias**, procure pelo cliente, telefone, aparelho ou número para saber se a garantia ainda vale. A lista junta consertos entregues e vendas do balcão. **Vencem em 15 dias** ajuda a chamar o cliente para uma revisão, e **Vencidas** guarda as dos últimos 90 dias.

## A receber

![A receber](imagens/receber.png)

Lista os aparelhos já entregues com saldo em aberto, dos mais antigos para os mais novos. **Cobrar** abre o WhatsApp com o valor na mensagem. Para registrar o pagamento, abra a ordem.

As parcelas de [vendas a prazo](#venda-a-prazo) também aparecem aqui, separadas entre vencidas e próximas.

Se um cliente pagou mais do que devia, como o sinal de uma ordem cancelada, ele aparece em **A devolver aos clientes**.

## Empresas com fatura

![Empresas](imagens/empresas.png)

Para clientes que mandam vários aparelhos e pagam tudo de uma vez. Configurar e fechar faturas exige a permissão de vender a prazo.

1. No cadastro do cliente, em **Cobrança por fatura**, marque a opção e informe em quantos dias a fatura vence.
2. Abra e entregue as ordens normalmente, sem receber na entrega. Elas ficam esperando em **Empresas** e não aparecem como dívida em A receber.
3. Em **Empresas**, escolha até que dia de entrega quer cobrar, confira as ordens e clique em **Fechar fatura**.
4. **Enviar no WhatsApp** manda o resumo com o Pix. **Imprimir** gera a fatura com o QR Code, que também pode ser salva em PDF.
5. Quando a empresa pagar, abra a fatura e use **Registrar pagamento**. O valor pode ser parcial, e as ordens mais antigas são quitadas primeiro.

![Fatura](imagens/fatura.png)

**Cancelar fatura** devolve as ordens para a próxima. Se já houver pagamento, estorne antes, no mesmo dia. A fatura não é nota fiscal.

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

1. Passe o leitor no código de barras, escolha um **Produto do estoque** ou adicione um **Item avulso**. Um celular usado à venda aparece em **Aparelho usado**.
2. Ajuste a quantidade e o preço. Para baixar o total, use **Dar desconto**, em reais ou percentual. Dar desconto e reduzir o preço exigem permissão.
3. Escolha a forma de pagamento. No Pix, o QR Code aparece na hora. No crédito, informe em quantas vezes, para o sistema usar a taxa certa. Se o cliente pagar de duas formas ou mais, use **Dividir pagamento** e informe o valor de cada uma.
4. Se quiser, use **Identificar cliente**. Assim a venda aparece no cadastro dele, e fica fácil encontrá-la depois.
5. Confira a **Garantia em dias**.
6. Clique em **Registrar venda**. O estoque baixa e o valor entra no caixa.

### Recibo

Depois da venda, clique em **Imprimir recibo** e escolha bobina de 80 mm, de 58 mm ou folha A4. O tamanho fica guardado neste computador. Na impressão, deixe as margens em **Nenhuma** e a escala em 100%. Para mandar pelo WhatsApp, abra a venda e use **Enviar recibo**.

O recibo não é nota fiscal.

### Encontrar uma venda

Em **Vendas > Procurar venda**, busque por número, cliente, telefone ou produto. A tela da venda mostra os itens, o cliente e até quando vale a garantia.

## Venda a prazo

![Venda a prazo](imagens/venda-prazo.png)

Para o cliente que paga a própria loja em parcelas. Exige permissão.

1. Na venda, clique em **Vender a prazo**. O cliente precisa ser identificado.
2. Se houver entrada, informe a forma e o valor.
3. Escolha quantas parcelas, até 24, e o primeiro vencimento. As outras vencem no mesmo dia dos meses seguintes.
4. Confira os valores e registre. As parcelas saem no recibo.

Quando o cliente pagar, abra a venda e use **Receber** na parcela. Dá para receber só uma parte. **Mudar data** registra outro vencimento combinado. O dinheiro entra no caixa do dia em que foi recebido.

- O lucro conta a venda inteira no dia em que ela foi feita, mesmo com parcelas em aberto.
- O sistema não calcula juros nem multa por atraso.
- Em uma devolução, o valor abate primeiro as parcelas em aberto, da última para a primeira. Só o que sobrar volta como dinheiro ou crédito.
- Para cancelar uma venda com parcela já recebida, estorne antes o recebimento.

> Não confunda com o cartão parcelado. No cartão, quem recebe em parcelas é a operadora: escolha **Crédito** e o número de vezes.

## Trocas e devoluções

Abra a venda e clique em **Trocar ou devolver**. Informe quantos produtos voltam e, para peças do estoque, se cada um **volta ao estoque** ou está **com defeito**. O que tem defeito vai para [Fora da loja](#peça-com-defeito), para acertar com o fornecedor. O valor devolvido já desconta o abatimento dado na venda. Depois escolha:

- **Trocar por outro produto:** o valor vira crédito em uma venda nova. Se o produto novo custar mais, o cliente paga a diferença. Se custar menos, o sistema mostra quanto devolver.
- **Devolver:** o dinheiro sai do caixa de hoje, na forma escolhida.

A venda original continua no dia em que foi feita, e a devolução entra no dia em que aconteceu. Uma devolução registrada por engano pode ser cancelada no mesmo dia, com o caixa aberto. Para desfazer uma troca, cancele a venda nova.

**Cancelar venda** é só para corrigir um erro, no mesmo dia, com o caixa aberto.

## Aparelhos usados

![Aparelho usado](imagens/usado.png)

Para comprar um aparelho, consertar e revender:

1. Em **Usados**, clique em **Comprar aparelho**. Informe quem está vendendo, com CPF ou CNPJ, o IMEI ou número de série, o valor pago e o preço de venda.
2. Imprima a **Declaração do vendedor** e colha a assinatura. Ela registra a origem do aparelho.
3. Lance os gastos: **Usar peça do estoque** dá baixa na peça, e **Lançar outro gasto** serve para serviços de fora.
4. Venda em **Vendas**, escolhendo o aparelho em **Aparelho usado**.

A tela mostra a compra, os gastos e o lucro de cada aparelho. A compra sai do caixa do dia, a não ser que você marque que já foi paga antes. No relatório, ela só entra no lucro quando o aparelho é vendido.

> O sistema não consulta o IMEI. Confira no site da Anatel, em Celular Legal, antes de pagar.

## Estoque

![Estoque](imagens/estoque.png)

Cadastre tanto as peças de conserto quanto os produtos do balcão. Em **Abrir**, você edita preços, dá entrada ou saída com o motivo e vê o histórico do item.

- **Avisar quando chegar a** define quando o item aparece como **Repor**.
- **Fornecedor** separa a [lista de compras](#lista-de-compras). A nota importada preenche sozinha.
- **Custo** é usado no lucro. Mudar o custo não altera ordens e vendas já registradas.
- **Serve nos modelos** guarda os aparelhos em que a peça serve, separados por vírgula. Busque por "A12" para saber qual película usar. No orçamento, as peças que servem no aparelho aparecem primeiro. "iPhone 12" não vale para o iPhone 12 Pro: escreva cada modelo.
- **Tirar de uso** esconde o item das listas de escolha sem apagar o histórico.

### Reajustar preços

![Reajuste de preços](imagens/precos.png)

**Reajustar preços** muda várias peças de uma vez. Exige a permissão de mudar preços.

1. Escolha se o cálculo parte do **preço de hoje** ou do **custo da peça**, e o percentual. Use um número negativo para baixar.
2. Escolha o arredondamento e, se quiser, filtre por nome ou fornecedor.
3. Confira os preços novos na lista. Desmarque as peças que não devem mudar. O sistema avisa quando um preço ficaria abaixo do custo.
4. Clique em **Reajustar**.

Orçamentos e vendas já feitos não mudam. Os preços antigos ficam em **Ajustes > Mudanças** (até 50 peças por reajuste).

### Leitor de código de barras

Serve qualquer leitor USB que funcione como teclado e tecle Enter no fim, que é o ajuste comum de fábrica. Sem leitor, digite o código e tecle Enter.

Para preparar, abra cada peça, clique em **Código** e passe o leitor. Duas peças em uso não podem ter o mesmo código.

Peças sem código de fábrica podem receber um código da loja. Veja [Etiquetas de produtos](#etiquetas-de-produtos).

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

## Importar clientes e peças de uma planilha

![Importar planilha](imagens/importar.png)

Para trazer o cadastro de outro sistema. Só administradores.

1. Em **Clientes** ou **Peças**, clique em **Importar planilha** e escolha um arquivo **.xlsx** ou **.csv**, com os nomes das colunas na primeira linha. Se o seu for .xls, abra no Excel e salve como .xlsx.
2. Confira de qual coluna vem cada campo. O sistema já tenta acertar pelos nomes.
3. Clique em **Conferir antes de importar**. Ele mostra quantas linhas entram e quais ficam de fora, com o motivo. Nada foi gravado até aqui.
4. Clique em **Importar agora**.

- Clientes com telefone já cadastrado ficam de fora. Se os telefones não tiverem DDD, informe o da loja.
- Peças que já existem ficam de fora, ou só têm o custo, o preço e o fornecedor atualizados, se você marcar essa opção. A quantidade delas não muda.
- Cada importação aceita até 5.000 linhas.

### Desfazer uma importação

A mesma tela lista as **Importações anteriores**. **Desfazer** apaga os clientes ou as peças que a planilha trouxe e volta os preços e custos que ela mudou. O que já foi usado em uma ordem ou venda, ou alterado depois, fica como está, e o sistema diz quantos foram mantidos. Importações feitas antes da versão 0.8.0 não podem ser desfeitas.

## Lista de compras

![Lista de compras](imagens/compras.png)

Junta, por fornecedor, as peças que chegaram à quantidade de aviso e as que faltam para ordens aprovadas ou aguardando peça. Confira as quantidades e use 0 no que não quer pedir agora.

1. Cadastre o WhatsApp do fornecedor uma vez.
2. **Pedir no WhatsApp** abre a conversa com a lista escrita. **Copiar lista** serve para outros meios.
3. Depois de pedir, clique em **Marcar como pedidas**. Elas saem da lista até chegarem.

Quando você dá entrada na peça ou importa a nota, o pedido é baixado sozinho.

## Serviços prontos

![Serviços](imagens/servicos.png)

Cadastre os consertos mais comuns, como "Troca de tela iPhone 13", com o preço da mão de obra e, se quiser, a peça usada. No orçamento, um clique traz os dois. O preço da peça é sempre o que está no Estoque.

## Caixa e despesas

![Caixa](imagens/caixa.png)

Para administradores e para quem tem a permissão do caixa. Mostra, por dia, o que entrou das ordens e das vendas e o que saiu em devoluções e despesas.

**Despesas** têm cinco tipos: compra de peças, aluguel e contas, salários e comissões, retirada do dono e outras. A compra e o conserto de aparelhos usados são lançados pela tela **Usados**.

**Sangria e reforço** são o dinheiro que sai da gaveta para o banco ou o cofre e o que entra como troco. Eles mudam o valor esperado na gaveta, mas não contam como despesa nem mexem no lucro. Só podem ser lançados no próprio dia. Uma retirada do dono para uso pessoal continua sendo despesa.

Para **fechar o caixa** no fim do dia:

1. Informe o troco inicial e conte o dinheiro da gaveta.
2. O sistema compara com o esperado e mostra se sobrou ou faltou.
3. Depois de fechado, o dia não aceita novos pagamentos, vendas ou despesas. **Reabrir caixa** desfaz o fechamento e apaga a contagem. Só administradores reabrem.

### Planilha para o contador

**Exportar para Excel**, no Caixa, baixa a planilha daquele dia. Nos Relatórios, a do período escolhido. O arquivo vai para a pasta Downloads do Windows. Ela tem seis abas: resumo, caixa, vendas, ordens entregues, fechamentos, e sangrias e reforços. Lançamentos estornados e cancelados ficam de fora, para as somas baterem.

A planilha traz nome e CPF ou CNPJ dos clientes. Envie só a quem precisa.

## Relatórios

![Relatórios](imagens/relatorios.png)

Só para administradores. Escolha o período no alto da tela.

| Quadro | Como é calculado |
|---|---|
| **Lucro do período** | Ordens entregues, taxas de diagnóstico e vendas, menos os descontos, o custo das peças usadas e dos serviços de outras oficinas, a taxa da maquininha e as despesas da loja |
| **Dinheiro que entrou e saiu** | Tudo o que foi recebido, menos a taxa da maquininha e todas as despesas |

Os dois números são diferentes de propósito. No lucro, a compra de peças não entra, porque a peça conta pelo custo quando é usada ou vendida. A retirada do dono também não, porque é uso do lucro. Já um sinal recebido hoje aparece no dinheiro que entrou, mas só vira lucro quando a ordem é entregue.

A taxa da maquininha é gravada em cada recebimento com cartão. Mudar o percentual só vale para os próximos.

O relatório também mostra recebimentos por forma, orçamentos aprovados e recusados, tempo médio até a entrega, garantias acionadas, descontos dados por funcionário e, por técnico, as entregas e a comissão.

### Metas e mês anterior

O quadro no alto dos relatórios mostra o faturamento, o lucro e as ordens entregues do mês. Em **Definir metas**, informe quanto quer alcançar em cada um. Use 0 para ficar sem aquela meta. As metas valem para todos os meses.

No mês em andamento, a comparação usa o mesmo número de dias do mês anterior: no dia 10, compara com o que havia até o dia 10.

### O que dá mais lucro

![O que dá mais lucro](imagens/lucro.png)

Em **Relatórios > O que dá mais lucro**, veja os serviços, as peças e as marcas que mais deixaram dinheiro no período, já sem o custo das peças. **Paradas no estoque** lista o que não tem saída há 90 dias ou mais e quanto dinheiro está preso ali.

### Tempo de conserto

![Tempo de conserto](imagens/tempo.png)

Em **Relatórios > Tempo de conserto**, veja quanto as ordens entregues no período ficaram em cada etapa e onde mais demoram. **Prazo para prometer** é o número de dias em que 8 de cada 10 aparelhos ficaram prontos, no total e por tipo. A tela também lista as ordens paradas há mais tempo na mesma situação.

Com poucas ordens, os números ainda variam bastante.

### Retornos em garantia

![Retornos em garantia](imagens/garantia.png)

Em **Relatórios > Retornos em garantia**, veja quanto a loja gastou para refazer consertos: peças pelo custo e serviços de outras oficinas, menos o que os fornecedores devolveram. O retorno conta para o técnico que fez o primeiro conserto, não para quem refez. O tempo do técnico não entra na conta.

### Origem dos clientes

![Origem dos clientes](imagens/origem.png)

Em **Relatórios > Origem dos clientes**, veja quantos clientes novos cada divulgação trouxe e quanto eles gastaram no período, em ordens entregues e vendas. Clientes antigos contam pela origem que está no cadastro. Vendas sem cliente não entram.

## Funcionários e comissão

![Funcionários](imagens/funcionarios.png)

Só para administradores. Cadastre cada pessoa com o próprio e-mail, para o histórico mostrar quem fez o quê. Ao cadastrar, escolha o tipo de acesso e marque o que a pessoa [também pode fazer](#quem-pode-fazer-o-quê). **Tirar acesso** encerra as sessões da pessoa na hora e mantém o histórico dela.

**Comissão em %** é calculada sobre as ordens entregues em que a pessoa é a responsável. Em **Ajustes > Cobrança**, escolha se a base é o total da ordem ou só a mão de obra.

- O valor é gravado na entrega. Mudar o percentual ou a base só vale para as próximas.
- Ela conta na entrega, mesmo que o cliente ainda não tenha pago.
- Orçamento recusado não gera comissão, nem sobre a taxa de diagnóstico.
- Ela sai do lucro no dia em que é paga.

### Pagar as comissões

![Comissões](imagens/comissoes.png)

1. Em **Funcionários** ou **Relatórios**, abra **Pagar comissões**.
2. Escolha até que dia de entrega quer acertar. O sistema soma o que ainda não foi pago a cada técnico e mostra as ordens.
3. Escolha a forma e clique em **Pagar**. A despesa entra no caixa de hoje. Não lance de novo no Caixa.
4. Imprima o **Demonstrativo** para o técnico assinar.

**Primeira vez:** as entregas antigas aparecem todas como não pagas. Se você já acertou com o técnico por fora, escolha a data até onde pagou e a opção **Já foi paga, não lançar no caixa**.

Depois de paga, a comissão da ordem não muda mais. **Cancelar** desfaz o pagamento e tira a despesa do caixa, desde que o caixa daquele dia esteja aberto.

## Mensagens do WhatsApp

Em **Ajustes > Mensagens**, mude os textos do jeito da sua loja. As palavras entre chaves são trocadas pelos dados da ordem:

| Palavra | Vira |
|---|---|
| `{cliente}` | Primeiro nome do cliente |
| `{loja}` | Nome da loja |
| `{ordem}` | Número da ordem |
| `{aparelho}` | Marca e modelo |
| `{valor}` | Valor em aberto. Só nos textos de cobrança e de parcela |
| `{dias}` | Há quantos dias o aparelho está pronto. Só no texto de aparelho esquecido |
| `{validade}` | Data em que o orçamento venceu. Só no texto de orçamento vencido |
| `{reserva}` | Aparelho emprestado. Só no texto de devolução do reserva |

Os textos de orçamento rápido, horário marcado, parcela e fatura usam palavras próprias, que aparecem abaixo de cada um.

Em **Link para avaliar a loja**, cole o endereço de avaliação do Google, que vai no fim da mensagem de pós-venda. Para desfazer uma mudança, use **Voltar ao texto original**.

## Pedidos do cliente sobre os próprios dados

A LGPD permite que o cliente peça uma cópia do que a loja guarda sobre ele ou peça para apagar. Um administrador faz isso no cadastro do cliente, em **Privacidade**. Antes, confirme que quem pede é mesmo o cliente.

- **Baixar cópia dos dados** gera um arquivo .zip com uma planilha, as fotos e as assinaturas.
- **Apagar dados do cliente** remove nome, telefone, e-mail, documento, observações, número de série, relatos, diagnósticos, laudos, horários marcados, fotos, assinaturas e o histórico das ordens. O link de acompanhamento deixa de abrir. Valores, peças e datas continuam nos relatórios, sem ligação com a pessoa.

**Isso não pode ser desfeito.** O sistema não apaga quem tem ordem em andamento ou valor em aberto, nem quem vendeu um aparelho usado à loja, porque o cadastro comprova a origem. As cópias de segurança já feitas continuam com os dados até serem substituídas.

> A loja pode ser obrigada a guardar alguns dados, por exemplo por causa de notas fiscais ou de uma garantia. Na dúvida, fale com o contador ou com um advogado antes de apagar.

## Listas do atendimento

![Listas do atendimento](imagens/atendimento.png)

Em **Ajustes > Atendimento**, monte as listas que a equipe usa. Escreva um item por linha.

- **Verificação na entrada e na saída:** uma lista vale para todos os aparelhos. Em **Criar lista para**, faça outra para um tipo, como Notebook, que já vem com sugestões. O tipo precisa ser escrito como na ordem. Ordens abertas continuam com a lista em que começaram.
- **Textos prontos:** frases para o defeito, o estado, o diagnóstico e o laudo.
- **Como o cliente conheceu a loja:** as opções da pergunta. Deixe vazio para não perguntar.

## Logo e cor do sistema

![Logo e cor](imagens/aparencia.png)

Em **Ajustes > Aparência**, clique em **Escolher imagem** para pôr a logo. Ela sai na ordem impressa, nos termos, no laudo, nos recibos, na fatura e na página do cliente. Uma imagem horizontal com fundo branco ou transparente fica melhor.

Na mesma tela, escolha uma das cores prontas ou use a da sua marca em **Outra cor**. A tela muda na hora para você ver como fica, e só vale para todos depois de **Salvar cor**. A página do cliente usa a mesma cor.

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

### Etiquetas de produtos

![Etiquetas de produtos](imagens/etiquetas-produto.png)

Para colar nas peças e nos produtos do balcão, com nome, preço e código de barras.

1. Em **Peças**, clique em **Etiquetas** e escolha o tamanho: 60 × 40, 50 × 30 ou 40 × 25 mm, ou folha A4 com 21 etiquetas.
2. Informe quantas quer de cada produto. **Uma por unidade em estoque** preenche tudo.
3. Se um produto não tiver código, clique em **Criar código**. O código da loja funciona na venda, na entrada e na contagem.
4. Na folha A4 já começada, informe quantas etiquetas foram usadas, para não desperdiçar o resto.

Imprima com margens **Nenhuma** e escala de 100%. Teste uma etiqueta com o seu leitor antes de imprimir muitas. Códigos com letras e muito longos podem não caber na etiqueta menor, e a tela avisa.

## Backup e restauração

O sistema faz uma cópia por dia e outra ao fechar, e guarda as dos últimos 7 dias em que foi usado.

**Segunda cópia:** essas cópias ficam no mesmo computador. Em **Ajustes > Backup**, escolha também um pendrive ou uma pasta do OneDrive ou Google Drive. Se o pendrive estiver desconectado, o sistema avisa ali e tenta de novo mais tarde. 
**Senha da segunda cópia:** os arquivos contêm dados dos clientes. Com **Proteger com senha**, quem achar o pendrive ou entrar na pasta não consegue ler nada. As cópias que já estavam na pasta também são protegidas.

- **Anote a senha fora do computador.** Sem ela, ninguém abre as cópias protegidas.
- Neste computador, a restauração não pede a senha. Em outro, pede.
- As cópias do próprio computador e a pasta de dados continuam sem senha. Proteja também a conta do Windows.

**Restaurar:** escolha a cópia em **Ajustes > Backup > Restaurar**. Todos os dados voltam ao que eram naquele dia, e todos precisam entrar de novo. Antes da troca, os dados atuais são guardados como "Dados de antes da restauração", para dar para voltar atrás.

**Trocar de computador:** instale o Bancada no novo, crie uma conta provisória, escolha em **Segunda cópia** a pasta onde estão os backups, sem definir senha, e restaure o mais recente, digitando a senha da cópia se ela tiver uma. Depois, entre com a conta de sempre. Se já havia uma cópia de hoje na pasta, ela aparece como "Cópia que já estava na pasta".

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
| "Estoque insuficiente" | Dê entrada da peça em **Peças** ou retire-a do orçamento |
| Não consigo registrar pagamento | O caixa de hoje foi fechado, o valor passa do saldo ou o orçamento ainda não foi salvo |
| Esqueci a senha | Administrador: use o [código de recuperação](#guardar-o-código-de-recuperação). Técnico: peça uma senha nova a um administrador |
| "Este telefone já está no cadastro" | Use o cadastro que aparece ou marque que é outra pessoa com o mesmo telefone |
| A nota não é aceita | O arquivo precisa ser o XML da NF-e, não o PDF nem o de uma nota de serviço |
| O leitor não faz nada | Clique no campo **Código de barras** antes de ler. Se o código aparecer mas nada acontecer, configure o leitor para teclar Enter no fim |
| "Muitas tentativas" ao entrar | Aguarde 15 minutos |
| "Está reservada para a ordem" | A peça foi separada para um orçamento aprovado. Compre outra, ou peça a quem cuida do estoque para liberar |
| A planilha não é aceita | Salve no Excel como .xlsx. Arquivos .xls antigos não são lidos |
| "Seu acesso não permite" | Peça a um administrador para liberar a permissão em **Funcionários** |
| O cliente não consegue aprovar | O orçamento venceu. Use **Renovar prazo** na ordem |
| "O desconto é de…, e o seu limite é de…" | Peça a um administrador para dar o desconto ou aumentar o seu limite em **Funcionários** |
| O leitor não lê a etiqueta do produto | Imprima com escala de 100% e margens **Nenhuma**. Se continuar, use uma etiqueta maior |
| O recibo sai pequeno ou com sobra de papel | Na impressão, escolha o papel da bobina, margens **Nenhuma** e escala de 100% |
| Não consigo fazer a segunda cópia | Conecte o pendrive ou confira se a pasta ainda existe |

Se o programa não abrir, os detalhes ficam em `%LOCALAPPDATA%\Bancada\bancada.log`. Envie esse arquivo ao suporte.
