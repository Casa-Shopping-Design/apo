export default function CarregandoMapaUnidades() {
  return (
    <div aria-busy="true" data-esqueleto className="flex flex-col gap-4">
      <p role="status" className="sr-only">
        Carregando o mapa de unidades.
      </p>
      <div className="h-10 w-72 max-w-full rounded-lg bg-trilho motion-safe:animate-pulse" />
      <div className="h-5 w-96 max-w-full rounded bg-trilho motion-safe:animate-pulse" />
      <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,56rem)_minmax(20rem,26rem)]">
        <div className="grid grid-cols-5 gap-1">
          {Array.from({ length: 30 }, (_, posicao) => (
            <div key={posicao} className="h-12 rounded-md bg-trilho motion-safe:animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-sm bg-trilho motion-safe:animate-pulse" />
      </div>
    </div>
  );
}
