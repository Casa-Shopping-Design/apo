// padding-bottom que o layout dá ao fim da coluna para o botão fixo do assistente não cobrir a última linha:
// 3,5rem do botão, 1rem até a borda e 1rem de respiro, mais a área segura do aparelho. Fica fora do componente
// porque Server Component não lê valor exportado de arquivo "use client".
export const classeFolgaBotaoAssistente = "pb-[calc(env(safe-area-inset-bottom)_+_5.5rem)]";
