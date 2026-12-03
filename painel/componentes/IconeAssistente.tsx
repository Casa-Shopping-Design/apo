// Balão de conversa com três barras subindo e um brilho no canto: pergunta, número e resposta num desenho só.
// O traço segue currentColor para o mesmo ícone servir no botão e no cabeçalho do painel.
export function IconeAssistente({ className = "" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path
        d="M5.5 6h8a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3H10l-4 3.25V17h-.5a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z"
        strokeWidth="1.8"
      />
      <path d="M6.5 14v-2M9.5 14v-3.5M12.5 14V9" strokeWidth="2" />
      <path
        d="M19.5 2c.3 1.3 1.2 2.2 2.5 2.5-1.3.3-2.2 1.2-2.5 2.5-.3-1.3-1.2-2.2-2.5-2.5 1.3-.3 2.2-1.2 2.5-2.5z"
        fill="currentColor"
        strokeWidth="1"
      />
    </svg>
  );
}
