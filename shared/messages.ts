/** Textos do WhatsApp. O link de acompanhamento e o de avaliação são acrescentados no fim, quando existem. */
export const MESSAGE_KINDS = ['quote', 'expired', 'part', 'ready', 'forgotten', 'update', 'debt', 'installment', 'invoice', 'loan', 'price', 'estimate', 'appointment', 'review'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];
export type Messages = Record<MessageKind, string>;

export const MESSAGE_LABEL: Record<MessageKind, string> = {
  quote: 'Orçamento aguardando resposta', expired: 'Orçamento vencido', part: 'Aguardando peça', ready: 'Pronto para retirada',
  forgotten: 'Aparelho esquecido na loja', update: 'Outras novidades da ordem', debt: 'Cobrança de valor em aberto', installment: 'Parcela de venda a prazo', invoice: 'Fatura de empresa', loan: 'Devolução do aparelho reserva', price: 'Orçamento rápido, envio do preço', estimate: 'Orçamento rápido sem retorno', appointment: 'Lembrete de horário marcado', review: 'Pós-venda',
};
const opening = 'Olá, {cliente}! Aqui é da {loja}, sobre a ordem {ordem} ({aparelho}).';
export const DEFAULT_MESSAGES: Messages = {
  quote: `${opening} O orçamento está pronto e aguarda sua resposta.`,
  expired: `${opening} O orçamento venceu em {validade}. Ainda quer fazer o conserto? Podemos renovar.`,
  part: `${opening} Estamos aguardando a chegada de uma peça para continuar o conserto.`,
  ready: `${opening} Seu aparelho está pronto para retirada.`,
  forgotten: `${opening} Seu aparelho está pronto há {dias} dias e continua na loja. Quando você pode vir buscar?`,
  update: `${opening} Temos novidades sobre o serviço.`,
  debt: `${opening} Ficou em aberto o valor de {valor}. Podemos combinar o pagamento?`,
  installment: 'Olá, {cliente}! Aqui é da {loja}, sobre a venda {venda}. A parcela {parcela}, de {valor}, com vencimento em {vencimento}, está em aberto. Podemos combinar o pagamento?',
  invoice: 'Olá! Aqui é da {loja}. A fatura {fatura}, de {cliente}, com {ordens}, é de {valor} e vence em {vencimento}.',
  loan: `${opening} O aparelho reserva {reserva} ainda está com você. Quando pode devolver?`,
  price: 'Olá, {cliente}! Aqui é da {loja}. {servico} no aparelho {aparelho} fica em {valor}.',
  estimate: 'Olá, {cliente}! Aqui é da {loja}. Passamos o valor de {valor} para {servico} no aparelho {aparelho}. Ainda quer fazer o conserto?',
  appointment: 'Olá, {cliente}! Aqui é da {loja}. Confirmando o seu horário: {dia}, às {hora}, {local}. Tudo certo para você?',
  review: 'Olá, {cliente}! Aqui é da {loja}. Tudo certo com o aparelho {aparelho} depois do conserto? Se puder, conte como foi o atendimento.',
};

const VARIABLES = ['cliente', 'loja', 'ordem', 'aparelho'] as const;
/** Avisos que não são de uma ordem têm as próprias variáveis. */
const OWN: Partial<Record<MessageKind, string[]>> = {
  installment: ['cliente', 'loja', 'venda', 'parcela', 'valor', 'vencimento'], invoice: ['cliente', 'loja', 'fatura', 'ordens', 'valor', 'vencimento'],
  price: ['cliente', 'loja', 'aparelho', 'servico', 'valor'], estimate: ['cliente', 'loja', 'aparelho', 'servico', 'valor'],
  appointment: ['cliente', 'loja', 'dia', 'hora', 'local'],
};
export const variablesOf = (kind: MessageKind): string[] => OWN[kind] ?? [...VARIABLES, ...(kind === 'debt' ? ['valor'] : kind === 'forgotten' ? ['dias'] : kind === 'expired' ? ['validade'] : kind === 'loan' ? ['reserva'] : [])];
/** Primeira palavra entre chaves que não existe neste texto, ou null. */
export const unknownVariable = (kind: MessageKind, template: string) =>
  [...template.matchAll(/\{([^{}]*)\}/g)].find(([, name]) => !variablesOf(kind).includes(name!))?.[0] ?? null;
/** Troca tudo de uma vez, para um nome de cliente com chaves não ser lido como variável. */
export const fillMessage = (template: string, values: Record<string, string>) =>
  template.replace(/\{([^{}]*)\}/g, (whole, name: string) => (Object.hasOwn(values, name) ? values[name]! : whole));
