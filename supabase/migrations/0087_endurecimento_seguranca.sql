-- Três correções da revisão de segurança de 24/12. Nenhuma função muda de assinatura, e o painel publicado
-- antes desta migration segue funcionando com ela.
-- 1. Bloqueio feito pela plataforma era desfeito por qualquer diretor do cliente: app.usuario.situacao não dizia
--    quem bloqueou, e alterar_situacao_usuario reativava a conta e zerava banned_until. A linha passa a guardar
--    a origem do bloqueio, e só a plataforma desfaz o que ela fez.
-- 2. Janela de suporte aceita seguia valendo até o fim depois de a pessoa sair de app.operador_plataforma.
-- 3. Todo perfil lia cnpj, conta_origem e plano_codigo do próprio cliente em app.tenant.

-- Nulo em conta ativa e em bloqueio anterior a esta migration, que o diretor segue podendo desfazer.
alter table app.usuario
  add column bloqueio_origem text check (bloqueio_origem in ('cliente', 'plataforma'));

-- Vale para qualquer caminho que mude a situação, não só alterar_situacao_usuario. Sem usuário na sessão quem
-- age é o suporte por SQL, já que o logado não tem update em app.usuario; com usuário, conta como plataforma
-- só o operador ativo. Para a plataforma assumir um bloqueio que o diretor fez, o suporte grava
-- bloqueio_origem = 'plataforma' na linha.
create function app.guardar_origem_bloqueio() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_ator uuid := app.usuario_atual();
  v_plataforma boolean := v_ator is null or app.operador_ativo(v_ator) is not null;
begin
  if new.situacao = 'bloqueado' then
    new.bloqueio_origem := case when v_plataforma then 'plataforma' else 'cliente' end;
    return new;
  end if;
  if old.bloqueio_origem = 'plataforma' and not v_plataforma then
    raise exception 'Conta bloqueada pela plataforma.' using errcode = '42501', hint = 'bloqueio_plataforma';
  end if;
  new.bloqueio_origem := null;
  return new;
end $$;
revoke execute on function app.guardar_origem_bloqueio() from public, anon, authenticated;
create trigger guardar_origem_bloqueio
  before update of situacao on app.usuario
  for each row when (old.situacao is distinct from new.situacao)
  execute function app.guardar_origem_bloqueio();

-- Corpo da 0050 com uma junção a mais na parte de suporte: a janela só vale enquanto a pessoa é operadora.
-- Com a conta ativa, que a função já exigia, é o mesmo critério de app.operador_ativo. A busca é pela chave de
-- app.operador_plataforma e só acontece para quem tem janela aceita.
create or replace function app.vinculos_vivos(p_usuario uuid)
returns table (tenant_id uuid, perfil text, criado_em timestamptz, escolhido_em timestamptz, origem text, acesso_id bigint,
               exige_segundo_fator boolean)
language sql stable security definer set search_path = '' as $$
  select ut.tenant_id, ut.perfil, ut.criado_em, ta.escolhido_em, 'vinculo', null::bigint, ut.exige_segundo_fator
  from app.usuario_tenant ut
  join app.tenant t on t.id = ut.tenant_id and t.status = 'ativo'
  join app.usuario u on u.id = ut.user_id and u.situacao = 'ativo'
  left join app.tenant_ativo ta on ta.user_id = ut.user_id and ta.tenant_id = ut.tenant_id
  where ut.user_id = p_usuario
  union all
  select * from (
    select distinct on (s.tenant_id)
      s.tenant_id, s.perfil_concedido, s.aceito_em, s.escolhido_em, 'suporte', s.id, true
    from app.acesso_suporte s
    join app.tenant t on t.id = s.tenant_id and t.status = 'ativo'
    join app.usuario u on u.id = s.user_id and u.situacao = 'ativo'
    join app.operador_plataforma o on o.user_id = s.user_id
    where s.user_id = p_usuario and s.situacao = 'aceito' and now() < s.fim
      and not exists (select 1 from app.usuario_tenant ut where ut.user_id = p_usuario and ut.tenant_id = s.tenant_id)
    order by s.tenant_id, s.aceito_em desc, s.id desc
  ) janelas
$$;
revoke execute on function app.vinculos_vivos(uuid) from public, anon, authenticated;

-- O painel lê só finalidade, e as funções que usam cnpj, conta_origem e plano_codigo são definer. Coluna nova
-- em app.tenant nasce fechada para o logado e entra nesta lista só se a tela precisar dela.
revoke select on app.tenant from authenticated;
grant select (id, razao_social, status, finalidade, subdominio) on app.tenant to authenticated;
