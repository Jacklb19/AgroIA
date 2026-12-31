/* Si hay con qué responder: la clave de Anthropic o la de Groq. */
export const hayModelo = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.GROQ_API_KEY);
