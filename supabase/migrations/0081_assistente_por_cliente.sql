-- Nome e imagem do assistente por cliente. Sem linha, o painel mostra "Assistente" e o ícone padrão. A imagem
-- fica no bucket privado 'assistente', na pasta do tenant, e o painel a mostra por URL assinada de validade curta.

-- Uma linha por tenant. O caminho repete o tenant no prefixo para a linha nunca apontar para a pasta de outro.
-- Excluir o tenant apaga a linha em cascata, mas a pasta no bucket só sai pela API do Storage, que o SQL não apaga.
create table app.assistente_configuracao (
  tenant_id uuid primary key references app.tenant(id) on delete cascade,
  nome text not null default 'Assistente' check (char_length(btrim(nome)) between 1 and 40),
  avatar_caminho text check (avatar_caminho ~ ('^' || tenant_id::text || '/avatar-[0-9]{1,16}\.(png|webp|jpg)$')),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);

-- Todo perfil do tenant lê, porque todo usuário vê o assistente. Escrita só pela função abaixo.
alter table app.assistente_configuracao enable row level security;
alter table app.assistente_configuracao force row level security;
create policy leitura_assistente on app.assistente_configuracao for select to authenticated
  using (tenant_id = (select app.tenant_atual()));
create policy segundo_fator on app.assistente_configuracao as restrictive for all to authenticated
  using ((select app.segundo_fator_cumprido()));
revoke all on table app.assistente_configuracao from public, anon, authenticated;
grant select on table app.assistente_configuracao to authenticated;

-- Grava nome e imagem e devolve o caminho que deixou de valer (trocado ou removido), para o painel apagar o
-- objeto antigo; caminho mantido devolve nulo, para o painel nunca apagar a imagem em uso. O caminho novo
-- precisa existir no bucket: o painel envia o arquivo antes de chamar. Permissão antes do conteúdo, para o
-- 42501 nunca depender do que foi mandado.
create function app.gravar_assistente_configuracao(p_nome text, p_avatar_caminho text, p_remover_avatar boolean)
returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_tenant uuid := app.tenant_atual();
  v_nome text := btrim(coalesce(p_nome, ''));
  v_anterior text;
  v_novo text;
begin
  if app.usuario_atual() is null or v_tenant is null then
    raise exception 'gravação exige usuário ligado a uma construtora' using errcode = '42501';
  end if;
  if not app.segundo_fator_cumprido() then
    raise exception 'gravação exige o segundo fator' using errcode = '42501';
  end if;
  if coalesce(app.perfil_atual(), '') <> 'diretor' then
    raise exception 'só o diretor configura o assistente' using errcode = '42501';
  end if;

  if char_length(v_nome) not between 1 and 40 then
    raise exception 'nome do assistente precisa ter de 1 a 40 caracteres' using errcode = '22023';
  end if;
  if p_avatar_caminho is not null and coalesce(p_remover_avatar, false) then
    raise exception 'imagem nova e remoção da imagem na mesma gravação' using errcode = '22023';
  end if;
  if p_avatar_caminho is not null then
    if p_avatar_caminho !~ ('^' || v_tenant::text || '/avatar-[0-9]{1,16}\.(png|webp|jpg)$') then
      raise exception 'caminho da imagem fora da pasta do cliente' using errcode = '22023';
    end if;
    if not exists (
      select 1 from storage.objects o where o.bucket_id = 'assistente' and o.name = p_avatar_caminho
    ) then
      raise exception 'imagem não encontrada no armazenamento' using errcode = '22023';
    end if;
  end if;

  -- Duas gravações simultâneas leriam o mesmo anterior, e o objeto da primeira ficaria sem dono.
  perform pg_advisory_xact_lock(hashtextextended('assistente_configuracao:' || v_tenant::text, 0));

  select c.avatar_caminho into v_anterior
  from app.assistente_configuracao c
  where c.tenant_id = v_tenant;

  v_novo := case
    when p_avatar_caminho is not null then p_avatar_caminho
    when coalesce(p_remover_avatar, false) then null
    else v_anterior
  end;

  insert into app.assistente_configuracao (tenant_id, nome, avatar_caminho, atualizado_em, atualizado_por)
  values (v_tenant, v_nome, v_novo, now(), app.usuario_atual())
  on conflict (tenant_id) do update
    set nome = excluded.nome,
        avatar_caminho = excluded.avatar_caminho,
        atualizado_em = excluded.atualizado_em,
        atualizado_por = excluded.atualizado_por;

  return case when v_anterior is distinct from v_novo then v_anterior end;
end;
$$;

revoke execute on function app.gravar_assistente_configuracao(text, text, boolean) from public, anon;
grant execute on function app.gravar_assistente_configuracao(text, text, boolean) to authenticated;

-- 256 KB e só os três formatos que o painel aceita; o Storage recusa o resto antes de gravar.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('assistente', 'assistente', false, 262144, array['image/png', 'image/webp', 'image/jpeg'])
on conflict (id) do nothing;

-- storage.objects é de todos os buckets, então não leva a restritiva segundo_fator: cada política fecha o
-- próprio bucket, a pasta do tenant e o segundo fator. Uma por ação, porque permissivas da mesma ação somam.
-- Ler é de todo perfil, que vê o assistente; enviar e apagar só o diretor, como na função de gravação.
create policy assistente_leitura on storage.objects for select to authenticated
  using (
    bucket_id = 'assistente'
    and (storage.foldername(name))[1] = (select app.tenant_atual())::text
    and (select app.segundo_fator_cumprido())
  );
create policy assistente_envio on storage.objects for insert to authenticated
  with check (
    bucket_id = 'assistente'
    and (storage.foldername(name))[1] = (select app.tenant_atual())::text
    and name ~ '^[0-9a-f-]{36}/avatar-[0-9]{1,16}\.(png|webp|jpg)$'
    and (select app.perfil_atual()) = 'diretor'
    and (select app.segundo_fator_cumprido())
  );
create policy assistente_remocao on storage.objects for delete to authenticated
  using (
    bucket_id = 'assistente'
    and (storage.foldername(name))[1] = (select app.tenant_atual())::text
    and (select app.perfil_atual()) = 'diretor'
    and (select app.segundo_fator_cumprido())
  );
