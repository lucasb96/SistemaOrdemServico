/** Textos do WhatsApp. O link de acompanhamento e o de avaliação são acrescentados no fim, quando existem. */
export const MESSAGE_KINDS = ['quote', 'expired', 'part', 'ready', 'forgotten', 'update', 'debt', 'installment', 'review'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];
export type Messages = Record<MessageKind, string>;

export const MESSAGE_LABEL: Record<MessageKind, string> = {
  quote: 'Orçamento aguardando resposta', expired: 'Orçamento vencido', part: 'Aguardando peça', ready: 'Pronto para retirada',
  forgotten: 'Aparelho esquecido na loja', update: 'Outras novidades da ordem', debt: 'Cobrança de valor em aberto', installment: 'Parcela de venda a prazo', review: 'Pós-venda',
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
  review: 'Olá, {cliente}! Aqui é da {loja}. Tudo certo com o aparelho {aparelho} depois do conserto? Se puder, conte como foi o atendimento.',
};

const VARIABLES = ['cliente', 'loja', 'ordem', 'aparelho'] as const;
/** A cobrança de parcela é de uma venda de balcão, que não tem ordem nem aparelho. */
export const variablesOf = (kind: MessageKind): string[] => (kind === 'installment' ? ['cliente', 'loja', 'venda', 'parcela', 'valor', 'vencimento'] : [...VARIABLES, ...(kind === 'debt' ? ['valor'] : kind === 'forgotten' ? ['dias'] : kind === 'expired' ? ['validade'] : [])]);
/** Primeira palavra entre chaves que não existe neste texto, ou null. */
export const unknownVariable = (kind: MessageKind, template: string) =>
  [...template.matchAll(/\{([^{}]*)\}/g)].find(([, name]) => !variablesOf(kind).includes(name!))?.[0] ?? null;
/** Troca tudo de uma vez, para um nome de cliente com chaves não ser lido como variável. */
export const fillMessage = (template: string, values: Record<string, string>) =>
  template.replace(/\{([^{}]*)\}/g, (whole, name: string) => (Object.hasOwn(values, name) ? values[name]! : whole));
