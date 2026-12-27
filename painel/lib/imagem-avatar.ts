// Formato da imagem do assistente pelos bytes iniciais. O tipo que o navegador informa e a extensão do nome
// vêm de quem envia e não provam nada; o Storage confere o tipo declarado, e por isso ele sai daqui.
export const limiteBytesAvatar = 256 * 1024;

export type FormatoAvatar = { extensao: "png" | "webp" | "jpg"; tipo: "image/png" | "image/webp" | "image/jpeg" };

const assinaturaPng = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const assinaturaJpeg = [0xff, 0xd8, 0xff];
const riff = [0x52, 0x49, 0x46, 0x46];
const webp = [0x57, 0x45, 0x42, 0x50];

function comecaCom(bytes: Uint8Array, assinatura: number[], deslocamento = 0): boolean {
  if (bytes.length < deslocamento + assinatura.length) return false;
  return assinatura.every((byte, posicao) => bytes[deslocamento + posicao] === byte);
}

export function detectarFormatoAvatar(bytes: Uint8Array): FormatoAvatar | null {
  if (comecaCom(bytes, assinaturaPng)) return { extensao: "png", tipo: "image/png" };
  if (comecaCom(bytes, assinaturaJpeg)) return { extensao: "jpg", tipo: "image/jpeg" };
  // WebP é um contêiner RIFF: "RIFF", quatro bytes de tamanho e "WEBP".
  if (comecaCom(bytes, riff) && comecaCom(bytes, webp, 8)) return { extensao: "webp", tipo: "image/webp" };
  return null;
}

export type ImagemAvatar = { valida: true; formato: FormatoAvatar } | { valida: false; motivo: "vazia" | "grande" | "formato" };

// Tamanho antes dos bytes, para arquivo grande nunca ser lido inteiro.
export function validarImagemAvatar(tamanho: number, bytesIniciais: Uint8Array): ImagemAvatar {
  if (tamanho <= 0) return { valida: false, motivo: "vazia" };
  if (tamanho > limiteBytesAvatar) return { valida: false, motivo: "grande" };
  const formato = detectarFormatoAvatar(bytesIniciais);
  return formato ? { valida: true, formato } : { valida: false, motivo: "formato" };
}

const fimPng = [0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
const cabecalhoPng = [0x49, 0x48, 0x44, 0x52];
const fimJpeg = [0xff, 0xd9];

// Arquivo cortado ou com lixo depois da assinatura passaria pela conferência do começo e apareceria quebrado
// para todo o cliente. Sem decodificar a imagem, dá para conferir o fecho de cada formato: o bloco IHDR e o
// IEND do PNG, o marcador final do JPEG e o tamanho que o contêiner do WebP declara. O arquivo tem no máximo
// 256 KB, então é lido inteiro.
export function imagemInteira(bytes: Uint8Array, formato: FormatoAvatar): boolean {
  if (formato.extensao === "png") {
    return comecaCom(bytes, cabecalhoPng, 12) && comecaCom(bytes, fimPng, bytes.length - fimPng.length);
  }
  if (formato.extensao === "jpg") return comecaCom(bytes, fimJpeg, bytes.length - fimJpeg.length);
  const declarado = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
  return declarado + 8 === bytes.length;
}

// Mesmo formato do check da 0081: pasta do tenant e nome com o instante do envio.
export function caminhoAvatar(tenantId: string, instante: number, formato: FormatoAvatar): string {
  return `${tenantId}/avatar-${Math.trunc(instante)}.${formato.extensao}`;
}
