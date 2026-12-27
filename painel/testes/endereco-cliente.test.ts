import { describe, expect, it } from "vitest";
import {
  caminhoConfereEndereco,
  decidirEndereco,
  lerDominioBase,
  lerOrigemPedida,
  subdominioDoHost,
  subdominioValido,
  urlDoCliente,
} from "../lib/endereco-cliente";

const base = "apotecs.com.br";

describe("lerDominioBase", () => {
  it("vazio, ausente ou fora do formato desliga o endereço por cliente", () => {
    expect(lerDominioBase(undefined)).toBeNull();
    expect(lerDominioBase("")).toBeNull();
    expect(lerDominioBase("   ")).toBeNull();
    expect(lerDominioBase("apotecs.com.br/caminho")).toBeNull();
    expect(lerDominioBase(".apotecs.com.br")).toBeNull();
  });

  it("devolve o domínio em minúsculas e sem espaço em volta", () => {
    expect(lerDominioBase(" Apotecs.com.br ")).toBe(base);
    expect(lerDominioBase("localhost")).toBe("localhost");
  });
});

describe("subdominioDoHost", () => {
  it("devolve o rótulo de um nível, sem porta e em minúsculas", () => {
    expect(subdominioDoHost("aurora.apotecs.com.br", base)).toBe("aurora");
    expect(subdominioDoHost("Aurora.Apotecs.com.br:443", base)).toBe("aurora");
    expect(subdominioDoHost("aurora.apotecs.com.br.", base)).toBe("aurora");
    expect(subdominioDoHost("obra-norte2.apotecs.com.br", base)).toBe("obra-norte2");
    expect(subdominioDoHost("aurora.localhost:3000", "localhost")).toBe("aurora");
    expect(subdominioDoHost("vizinha.localhost:3000", "localhost")).toBe("vizinha");
  });

  it("o próprio domínio base e os endereços da plataforma são neutros", () => {
    expect(subdominioDoHost("apotecs.com.br", base)).toBeNull();
    expect(subdominioDoHost("localhost:3000", "localhost")).toBeNull();
    for (const rotulo of ["app", "www", "demo"]) {
      expect(subdominioDoHost(`${rotulo}.apotecs.com.br`, base)).toBeNull();
    }
  });

  it("host de outro domínio, IP e dois níveis são neutros", () => {
    expect(subdominioDoHost("apo-git-teste.vercel.app", base)).toBeNull();
    expect(subdominioDoHost("aurora.apotecs.com.br.atacante.com", base)).toBeNull();
    expect(subdominioDoHost("auroraapotecs.com.br", base)).toBeNull();
    expect(subdominioDoHost("127.0.0.1:3000", "localhost")).toBeNull();
    expect(subdominioDoHost("[::1]:3000", "localhost")).toBeNull();
    expect(subdominioDoHost("a.b.apotecs.com.br", base)).toBeNull();
    expect(subdominioDoHost("aurora.vizinha.localhost:3000", "localhost")).toBeNull();
  });

  it("rótulo fora do formato da 0056 é neutro", () => {
    for (const rotulo of ["ab", "1aurora", "aurora-", "-aurora", "xn--aurora", "au--rora", "aurora_sul", "a".repeat(31)]) {
      expect(subdominioDoHost(`${rotulo}.apotecs.com.br`, base)).toBeNull();
    }
    expect(subdominioDoHost("abc.apotecs.com.br", base)).toBe("abc");
    expect(subdominioDoHost(`${"a".repeat(30)}.apotecs.com.br`, base)).toBe("a".repeat(30));
  });

  it("sem host ou sem domínio base não há rótulo", () => {
    expect(subdominioDoHost(null, base)).toBeNull();
    expect(subdominioDoHost("", base)).toBeNull();
    expect(subdominioDoHost("aurora.apotecs.com.br", null)).toBeNull();
  });
});

describe("decidirEndereco", () => {
  it("sem rótulo libera, com ou sem sessão", () => {
    expect(decidirEndereco({ rotulo: null, subdominioClaim: "aurora", temSessao: true })).toBe("liberado");
    expect(decidirEndereco({ rotulo: null, subdominioClaim: null, temSessao: false })).toBe("liberado");
  });

  it("sem sessão segue para a tela de entrar", () => {
    expect(decidirEndereco({ rotulo: "aurora", subdominioClaim: null, temSessao: false })).toBe("sem-sessao");
  });

  it("claim igual ao rótulo libera", () => {
    expect(decidirEndereco({ rotulo: "aurora", subdominioClaim: "aurora", temSessao: true })).toBe("liberado");
  });

  it("claim diferente ou ausente pede a troca", () => {
    expect(decidirEndereco({ rotulo: "aurora", subdominioClaim: "vizinha", temSessao: true })).toBe("trocar");
    expect(decidirEndereco({ rotulo: "aurora", subdominioClaim: null, temSessao: true })).toBe("trocar");
  });
});

describe("caminhoConfereEndereco", () => {
  it("deixa de fora a entrada, a saída, a página de aviso, o monitor e os webhooks da origem", () => {
    for (const caminho of ["/endereco-errado", "/entrar", "/sair", "/manutencao", "/esqueci-senha", "/auth/confirmar", "/api/saude", "/api/origem/erp", "/api/origem/crm/abc"]) {
      expect(caminhoConfereEndereco(caminho)).toBe(false);
    }
  });

  it("confere as telas do painel e as rotas com sessão", () => {
    for (const caminho of ["/", "/obras", "/caixa", "/api/assistente", "/api/carga", "/auditoria/exportar", "/seguranca/senha"]) {
      expect(caminhoConfereEndereco(caminho)).toBe(true);
    }
  });
});

describe("urlDoCliente", () => {
  it("monta o endereço do cliente no mesmo protocolo e porta", () => {
    expect(urlDoCliente("aurora", base, "https:")).toBe("https://aurora.apotecs.com.br");
    expect(urlDoCliente("aurora", base, "https", "")).toBe("https://aurora.apotecs.com.br");
    expect(urlDoCliente("vizinha", "localhost", "http:", "3000")).toBe("http://vizinha.localhost:3000");
  });

  it("subdomínio fora do formato, domínio ausente ou protocolo estranho não viram link", () => {
    expect(urlDoCliente(null, base, "https:")).toBeNull();
    expect(urlDoCliente("atacante.com/", base, "https:")).toBeNull();
    expect(urlDoCliente("aurora@atacante", base, "https:")).toBeNull();
    expect(urlDoCliente("www", base, "https:")).toBeNull();
    expect(urlDoCliente("aurora", null, "https:")).toBeNull();
    expect(urlDoCliente("aurora", base, "javascript:")).toBeNull();
  });

  it("porta que não é número fica de fora", () => {
    expect(urlDoCliente("aurora", base, "https:", "3000@atacante.com")).toBe("https://aurora.apotecs.com.br");
  });
});

describe("lerOrigemPedida", () => {
  it("lê rótulo, protocolo e porta do cabeçalho que o proxy grava", () => {
    expect(lerOrigemPedida("http://aurora.localhost:3000", "localhost")).toEqual({ rotulo: "aurora", protocolo: "http:", porta: "3000" });
    expect(lerOrigemPedida("https://aurora.apotecs.com.br", base)).toEqual({ rotulo: "aurora", protocolo: "https:", porta: "" });
  });

  it("host neutro, cabeçalho ausente ou ilegível ficam sem rótulo", () => {
    expect(lerOrigemPedida("https://demo.apotecs.com.br", base).rotulo).toBeNull();
    expect(lerOrigemPedida("https://aurora.apotecs.com.br", null).rotulo).toBeNull();
    expect(lerOrigemPedida(null, base)).toEqual({ rotulo: null, protocolo: "https:", porta: "" });
    expect(lerOrigemPedida("isto não é origem", base).rotulo).toBeNull();
  });
});

describe("subdominioValido", () => {
  it("aceita só texto no formato do banco, fora os endereços da plataforma", () => {
    expect(subdominioValido("aurora")).toBe(true);
    expect(subdominioValido("demo")).toBe(false);
    expect(subdominioValido("Aurora")).toBe(false);
    expect(subdominioValido(7)).toBe(false);
    expect(subdominioValido(undefined)).toBe(false);
  });
});
