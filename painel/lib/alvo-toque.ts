// Link de texto de 14 px: em tela de toque a área tocável cresce 14 px para cima e para baixo e passa de 44 px,
// seja o link uma caixa de linha (17 px) ou um item de flex (20 px). O respiro e a margem negativa se anulam,
// então nada sai do lugar, mesmo quando o texto quebra em duas linhas; o relative deixa o link por cima do texto
// vizinho. Com mouse o desenho fica como está.
export const alvoToque = "pointer-coarse:relative pointer-coarse:z-1 pointer-coarse:-my-3.5 pointer-coarse:py-3.5";
