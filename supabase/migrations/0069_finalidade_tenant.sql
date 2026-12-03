-- Base de teste dentro da produção: um tenant com os dados fictícios da demo, isolado pelo mesmo RLS dos
-- clientes, para o João e os sócios testarem o painel de ponta a ponta sem tocar em cliente real.
-- A finalidade diz quem pode gravar no tenant:
--   cliente: dado real, que só entra pela carga controlada da API;
--   demo: a demo de vendas, carregada por carregar_demo.py e contada na saúde da carga;
--   teste: dado fictício num banco de cliente, carregado por carregar_demo.py e fora da saúde e da agenda.
-- carregar_demo.py apaga o raw inteiro de cada endpoint antes de gravar, por isso recusa tenant de cliente.

alter table app.tenant
  add column finalidade text not null default 'cliente'
    constraint tenant_finalidade_check check (finalidade in ('cliente', 'demo', 'teste'));

comment on column app.tenant.finalidade is
  'cliente (dado real, carga pela API), demo (demo de vendas) ou teste (dado fictício na produção). Não muda depois de criado';

update app.tenant set finalidade = 'demo' where conta_origem = 'demo';

-- Trocar a finalidade abriria um cliente real para a carga da demo, ou poria dado fictício na conta de um
-- cliente. Quem precisa de outra finalidade cria outro tenant.
create function app.manter_finalidade_tenant() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.finalidade is distinct from old.finalidade then
    raise exception 'A finalidade do tenant não muda depois de criado; crie outro tenant.' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function app.manter_finalidade_tenant() from public, anon, authenticated;

create trigger manter_finalidade
  before update of finalidade on app.tenant
  for each row execute function app.manter_finalidade_tenant();

-- Sem linha em app.origem_configuracao, o botão recusa o pedido, a agenda não cria pedido e o controlador não
-- reserva (0044, 0052). A regra fica no banco para nenhum cadastro feito à mão ligar a carga da API num
-- tenant de demo ou de teste, que mandaria o controlador atrás de um Environment que não existe.
-- Definer porque a conferência não pode depender de o autor da escrita enxergar o tenant pelo RLS.
create function app.exigir_cliente_na_configuracao() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from app.tenant t where t.id = new.tenant_id and t.finalidade <> 'cliente') then
    raise exception 'Tenant de demo ou de teste não tem carga pela API.' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function app.exigir_cliente_na_configuracao() from public, anon, authenticated;

create trigger exigir_cliente
  before insert or update of tenant_id on app.origem_configuracao
  for each row execute function app.exigir_cliente_na_configuracao();

-- Mesmo corpo da 0052, sem os tenants de teste. A base de teste é carregada à mão quando alguém quer, e a
-- idade da carga dela acenderia o 503 do monitor da produção, que hoje responde 'sem_agenda'.
-- O(t) em tenants, com duas buscas por índice em carga_execucao e uma pela chave em origem_configuracao.
create or replace function public.ultima_carga() returns table (concluida_em timestamptz, situacao text)
language sql stable security definer set search_path = '' as $$
  with por_tenant as (
    select
      (select max(ce.terminado_em)
       from app.carga_execucao ce
       where ce.tenant_id = t.id and ce.situacao = 'ok' and ce.endpoint = 'staging') as concluida,
      (select ce.situacao
       from app.carga_execucao ce
       where ce.tenant_id = t.id and ce.endpoint = 'staging'
       order by ce.iniciado_em desc
       limit 1) as recente
    from app.tenant t
    where t.status = 'ativo'
      and t.finalidade <> 'teste'
      and not exists (
        select 1 from app.origem_configuracao c where c.tenant_id = t.id and c.modo_carga = 'manual')
  )
  select
    case when bool_and(concluida is not null) then min(concluida) end,
    case
      when count(*) = 0 then 'sem_agenda'
      when bool_or(recente = 'falha') then 'falha'
      when bool_or(recente = 'executando') then 'executando'
      when bool_and(recente = 'ok') then 'ok'
    end
  from por_tenant
$$;
revoke execute on function public.ultima_carga() from public, authenticated;
grant execute on function public.ultima_carga() to anon, authenticated;
