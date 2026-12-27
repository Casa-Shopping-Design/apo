import { describe, expect, it } from "vitest";
import { caminhoAvatar, detectarFormatoAvatar, imagemInteira, limiteBytesAvatar, validarImagemAvatar } from "../lib/imagem-avatar";

// Cabeçalhos mínimos de cada formato, com bytes quaisquer depois, como chegam do arquivo enviado.
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const webp = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
const texto = new TextEncoder().encode("<svg xmlns=");

describe("detectarFormatoAvatar", () => {
  it("reconhece PNG, JPEG e WebP pela assinatura", () => {
    expect(detectarFormatoAvatar(png)).toEqual({ extensao: "png", tipo: "image/png" });
    expect(detectarFormatoAvatar(jpeg)).toEqual({ extensao: "jpg", tipo: "image/jpeg" });
    expect(detectarFormatoAvatar(webp)).toEqual({ extensao: "webp", tipo: "image/webp" });
  });

  it("recusa RIFF que não é WebP, como um WAV", () => {
    const wav = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45]);
    expect(detectarFormatoAvatar(wav)).toBeNull();
  });

  it("recusa SVG, GIF e assinatura cortada", () => {
    expect(detectarFormatoAvatar(texto)).toBeNull();
    expect(detectarFormatoAvatar(new TextEncoder().encode("GIF89a"))).toBeNull();
    expect(detectarFormatoAvatar(png.slice(0, 5))).toBeNull();
    expect(detectarFormatoAvatar(webp.slice(0, 10))).toBeNull();
    expect(detectarFormatoAvatar(new Uint8Array())).toBeNull();
  });
});

describe("validarImagemAvatar", () => {
  it("aceita cada formato até 256 KB", () => {
    expect(validarImagemAvatar(limiteBytesAvatar, png)).toEqual({ valida: true, formato: { extensao: "png", tipo: "image/png" } });
    expect(validarImagemAvatar(1024, jpeg)).toMatchObject({ valida: true });
    expect(validarImagemAvatar(1024, webp)).toMatchObject({ valida: true });
  });

  it("recusa arquivo acima de 256 KB mesmo com bytes certos", () => {
    expect(validarImagemAvatar(limiteBytesAvatar + 1, png)).toEqual({ valida: false, motivo: "grande" });
  });

  it("recusa arquivo vazio", () => {
    expect(validarImagemAvatar(0, new Uint8Array())).toEqual({ valida: false, motivo: "vazia" });
  });

  it("recusa bytes falsos, qualquer que seja a extensão ou o tipo informado", () => {
    // Um "foto.png" que na verdade é texto: o validador não recebe nome nem tipo, só os bytes.
    expect(validarImagemAvatar(texto.length, texto)).toEqual({ valida: false, motivo: "formato" });
  });
});

describe("caminhoAvatar", () => {
  it("monta o caminho no formato que a 0081 aceita", () => {
    const tenant = "0e000000-0000-4000-8000-0000000081a1";
    expect(caminhoAvatar(tenant, 1765370000123, { extensao: "webp", tipo: "image/webp" })).toBe(`${tenant}/avatar-1765370000123.webp`);
    expect(caminhoAvatar(tenant, 1765370000123, { extensao: "jpg", tipo: "image/jpeg" })).toMatch(
      new RegExp(`^${tenant}/avatar-[0-9]{1,16}\\.(png|webp|jpg)$`),
    );
  });
});

describe("imagemInteira", () => {
  const formatoPng = { extensao: "png", tipo: "image/png" } as const;
  const formatoJpeg = { extensao: "jpg", tipo: "image/jpeg" } as const;
  const formatoWebp = { extensao: "webp", tipo: "image/webp" } as const;
  const fimPng = [0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
  const pngInteira = Uint8Array.from([...png, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, ...fimPng]);

  it("aceita PNG com IHDR e IEND, JPEG fechado e WebP com o tamanho declarado", () => {
    expect(imagemInteira(pngInteira, formatoPng)).toBe(true);
    expect(imagemInteira(Uint8Array.from([...jpeg, 0x00, 0xff, 0xd9]), formatoJpeg)).toBe(true);
    const corpoWebp = new Uint8Array(0x24 + 8);
    corpoWebp.set(webp);
    expect(imagemInteira(corpoWebp, formatoWebp)).toBe(true);
  });

  it("recusa assinatura de PNG seguida de lixo, PNG cortado, JPEG sem fecho e WebP de tamanho errado", () => {
    expect(imagemInteira(Uint8Array.from([...png.slice(0, 8), 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]), formatoPng)).toBe(false);
    expect(imagemInteira(pngInteira.slice(0, pngInteira.length - 4), formatoPng)).toBe(false);
    expect(imagemInteira(jpeg, formatoJpeg)).toBe(false);
    expect(imagemInteira(webp, formatoWebp)).toBe(false);
  });
});
