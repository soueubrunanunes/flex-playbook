-- =====================================================================
-- Playbook de Vendas Flex: banco de dados no Supabase
-- Como usar: Supabase > SQL Editor > New query > colar tudo > Run.
-- Pode rodar de novo sem problema: o script não apaga nada que já exista.
-- =====================================================================

-- ---------- Tabelas ----------
create table if not exists public.profiles (
  id        uuid primary key references auth.users(id) on delete cascade,
  email     text not null,
  nome      text not null,
  papel     text not null default 'vendedor' check (papel in ('vendedor','gestor')),
  criado_em timestamptz not null default now()
);

create table if not exists public.categorias (
  id    text primary key,
  nome  text not null,
  icone text not null,
  ordem int  not null default 0
);

create table if not exists public.etapas (
  n         int primary key,
  nome      text not null,
  objetivo  text not null,
  perguntas jsonb not null default '[]'::jsonb,
  avance    text not null default ''
);

create table if not exists public.situacoes (
  id             text primary key,
  titulo         text not null,
  categoria      text not null references public.categorias(id),
  etapa          int  references public.etapas(n),
  icone          text not null default 'chat',
  pergunta       text not null,
  evite          text not null default '',
  caminhos       jsonb not null default '[]'::jsonb,
  materiais      jsonb not null default '[]'::jsonb,
  ordem          int  not null default 0,
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid references auth.users(id) on delete set null
);

create table if not exists public.situacoes_historico (
  id          bigserial primary key,
  situacao_id text not null,
  acao        text not null,
  dados       jsonb not null,
  em          timestamptz not null default now(),
  por         uuid
);

create table if not exists public.consultas (
  id          bigserial primary key,
  situacao_id text not null references public.situacoes(id) on delete cascade,
  user_id     uuid not null default auth.uid(),
  em          timestamptz not null default now()
);
create index if not exists consultas_em_idx on public.consultas (em);

-- ---------- Funções ----------
-- Diz se quem está logado é gestor.
create or replace function public.eh_gestor()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and papel = 'gestor');
$$;

-- Quando você cria um usuário no painel, o perfil é criado sozinho (como vendedor).
create or replace function public.novo_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, nome)
  values (
    new.id,
    new.email,
    initcap(replace(replace(replace(split_part(new.email, '@', 1), '.', ' '), '_', ' '), '-', ' '))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists ao_criar_usuario on auth.users;
create trigger ao_criar_usuario
  after insert on auth.users
  for each row execute function public.novo_usuario();

-- Cria o perfil de quem já existir.
insert into public.profiles (id, email, nome)
select u.id, u.email,
       initcap(replace(replace(replace(split_part(u.email, '@', 1), '.', ' '), '_', ' '), '-', ' '))
from auth.users u
on conflict (id) do nothing;

-- Carimba quem editou e guarda a versão anterior no histórico.
create or replace function public.situacao_antes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.atualizado_em := now();
  new.atualizado_por := auth.uid();
  return new;
end;
$$;

create or replace function public.situacao_depois()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    insert into public.situacoes_historico (situacao_id, acao, dados, por)
    values (old.id, 'excluida', to_jsonb(old), auth.uid());
    return old;
  else
    insert into public.situacoes_historico (situacao_id, acao, dados, por)
    values (old.id, 'editada', to_jsonb(old), auth.uid());
    return new;
  end if;
end;
$$;

drop trigger if exists situacao_antes_trg on public.situacoes;
create trigger situacao_antes_trg before insert or update on public.situacoes
  for each row execute function public.situacao_antes();

drop trigger if exists situacao_depois_trg on public.situacoes;
create trigger situacao_depois_trg after update or delete on public.situacoes
  for each row execute function public.situacao_depois();

-- Quantas consultas cada situação teve nos últimos 30 dias.
create or replace function public.contagem_consultas()
returns table (situacao_id text, total bigint)
language sql stable security definer set search_path = public as $$
  select c.situacao_id, count(*)::bigint
  from public.consultas c
  where c.em > now() - interval '30 days'
  group by c.situacao_id;
$$;

-- ---------- Segurança (RLS): quem pode o quê ----------
alter table public.profiles            enable row level security;
alter table public.categorias          enable row level security;
alter table public.etapas              enable row level security;
alter table public.situacoes           enable row level security;
alter table public.situacoes_historico enable row level security;
alter table public.consultas           enable row level security;

drop policy if exists profiles_ver     on public.profiles;
drop policy if exists profiles_editar  on public.profiles;
create policy profiles_ver    on public.profiles for select to authenticated
  using (id = auth.uid() or public.eh_gestor());
create policy profiles_editar on public.profiles for update to authenticated
  using (public.eh_gestor()) with check (public.eh_gestor());

drop policy if exists categorias_ver    on public.categorias;
drop policy if exists categorias_editar on public.categorias;
create policy categorias_ver    on public.categorias for select to authenticated using (true);
create policy categorias_editar on public.categorias for all    to authenticated
  using (public.eh_gestor()) with check (public.eh_gestor());

drop policy if exists etapas_ver    on public.etapas;
drop policy if exists etapas_editar on public.etapas;
create policy etapas_ver    on public.etapas for select to authenticated using (true);
create policy etapas_editar on public.etapas for all    to authenticated
  using (public.eh_gestor()) with check (public.eh_gestor());

drop policy if exists situacoes_ver    on public.situacoes;
drop policy if exists situacoes_editar on public.situacoes;
create policy situacoes_ver    on public.situacoes for select to authenticated using (true);
create policy situacoes_editar on public.situacoes for all    to authenticated
  using (public.eh_gestor()) with check (public.eh_gestor());

drop policy if exists historico_ver on public.situacoes_historico;
create policy historico_ver on public.situacoes_historico for select to authenticated
  using (public.eh_gestor());

drop policy if exists consultas_registrar on public.consultas;
create policy consultas_registrar on public.consultas for insert to authenticated
  with check (user_id = auth.uid());

-- ---------- Permissões de acesso pela API ----------
-- Quem não está logado (anon) não acessa nada.
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all functions in schema public from anon;
revoke execute on all functions in schema public from public;

grant usage on schema public to authenticated;
grant select on public.profiles, public.categorias, public.etapas, public.situacoes to authenticated;
grant update on public.profiles to authenticated;
grant insert, update, delete on public.categorias, public.etapas, public.situacoes to authenticated;
grant select on public.situacoes_historico to authenticated;
grant insert on public.consultas to authenticated;
grant usage on sequence public.consultas_id_seq to authenticated;
grant execute on function public.eh_gestor()          to authenticated;
grant execute on function public.contagem_consultas() to authenticated;

-- ---------- Conteúdo inicial (EXEMPLO; o gestor edita depois pelo site) ----------

insert into public.categorias (id, nome, icone, ordem) values
  ('objecoes', 'Objeções', 'chat', 0),
  ('concorrentes', 'Concorrentes', 'shield', 1),
  ('preco', 'Preço e desconto', 'percent', 2),
  ('proposta', 'Proposta', 'file', 3)
on conflict (id) do nothing;

insert into public.etapas (n, nome, objetivo, perguntas, avance) values
  (1, 'Preparar', 'Chegar na conversa sabendo quem é o cliente e o que provavelmente importa para ele.', $j$["O que já sei sobre essa empresa e essa pessoa?", "Qual problema costuma levar alguém assim até nós?"]$j$::jsonb, 'Você tem uma hipótese de problema e uma pergunta de abertura pronta.'),
  (2, 'Conectar', 'Criar abertura para o cliente falar com franqueza.', $j$["Como está sendo o seu dia a dia com isso hoje?", "O que fez você buscar uma conversa agora?"]$j$::jsonb, 'O cliente fala do problema em suas próprias palavras.'),
  (3, 'Diagnosticar', 'Entender o problema, o impacto dele e quem decide.', $j$["O que acontece se isso continuar como está?", "Quem mais participa dessa decisão?"]$j$::jsonb, 'Você consegue dizer o problema, o impacto e o decisor sem consultar anotações.'),
  (4, 'Recomendar', 'Ligar a solução ao problema que o cliente descreveu.', $j$["Dos pontos que você citou, qual pesa mais?", "Isso faz sentido para o seu cenário?"]$j$::jsonb, 'O cliente confirma que a recomendação resolve o que ele disse.'),
  (5, 'Validar', 'Testar se a recomendação se sustenta antes de pedir decisão.', $j$["O que ainda ficou em dúvida?", "O que faltaria para você se sentir seguro?"]$j$::jsonb, 'As dúvidas estão na mesa e respondidas, sem objeção escondida.'),
  (6, 'Avançar', 'Combinar o próximo passo com data e responsável.', $j$["Qual o próximo passo que faz sentido para você?", "Quem precisa estar nessa conversa e quando?"]$j$::jsonb, 'Existe um próximo passo marcado, com data.'),
  (7, 'Desenvolver', 'Manter e ampliar a relação depois do fechamento.', $j$["O que você esperava ver nos primeiros 30 dias?", "Quem mais da empresa poderia ganhar com isso?"]$j$::jsonb, 'O cliente indica outro uso ou outra pessoa.')
on conflict (n) do nothing;

insert into public.situacoes (id, titulo, categoria, etapa, icone, pergunta, evite, caminhos, materiais, ordem) values
  ('esta-caro', 'Está caro', 'objecoes', 3, 'dollar', 'Quando você diz caro, está comparando com qual alternativa?', 'Oferecer desconto antes de entender o que ele resolve.', $j$[{"nome": "Orçamento", "cliente": "Está fora do que temos de verba.", "faca": "Revise o escopo ou proponha faseamento antes de falar em desconto.", "fala": "Entendi. Se eu ajustar o escopo para caber na verba de agora, o que seria prioridade para vocês?"}, {"nome": "Comparação", "cliente": "O outro fornecedor cobra menos.", "faca": "Mostre a diferença com evidência: case, dado ou demonstração.", "fala": "Faz sentido comparar. Posso te mostrar o que está incluído aqui e o que costuma ficar de fora nas outras propostas?"}, {"nome": "Retorno", "cliente": "Não vejo o retorno ainda.", "faca": "Volte ao impacto do problema e refaça o cálculo com as premissas dele.", "fala": "Vamos refazer a conta juntos, usando os números que você me passou?"}]$j$::jsonb, $j$[{"tipo": "Case", "titulo": "Cliente do mesmo porte"}, {"tipo": "Modelo", "titulo": "Proposta com premissas"}]$j$::jsonb, 0),
  ('vou-pensar', 'Vou pensar', 'objecoes', 6, 'clock', 'O que, especificamente, você quer pensar melhor?', 'Aceitar o "vou pensar" sem marcar um próximo passo.', $j$[{"nome": "Dúvida escondida", "cliente": "Preciso ver com calma.", "faca": "Peça para ele apontar o ponto que ainda pesa, sem pressionar.", "fala": "Claro. Para eu te ajudar a pensar, o que ainda não ficou claro para você?"}, {"nome": "Falta de decisor", "cliente": "Preciso conversar com meu sócio.", "faca": "Ofereça participar da conversa ou preparar um resumo para ele.", "fala": "Quer que eu monte um resumo de uma página para você levar para ele?"}, {"nome": "Sem urgência", "cliente": "Não é para agora.", "faca": "Combine uma data de retorno e o motivo dela.", "fala": "Combinado. Posso te procurar na semana do dia 15 para ver como ficou?"}]$j$::jsonb, $j$[{"tipo": "Modelo", "titulo": "Resumo de uma página para o decisor"}]$j$::jsonb, 1),
  ('ja-temos-fornecedor', 'Já temos fornecedor', 'objecoes', 3, 'brief', 'Como está sendo o trabalho com ele hoje?', 'Falar mal do concorrente ou do fornecedor atual.', $j$[{"nome": "Satisfeito", "cliente": "Estamos bem atendidos.", "faca": "Não ataque o fornecedor. Peça para ver se há algo que ele não cobre.", "fala": "Que bom. Tem algo que vocês gostariam que ele fizesse e hoje não faz?"}, {"nome": "Insatisfeito", "cliente": "Tem alguns problemas, mas é um trabalho.", "faca": "Explore o custo de ficar como está antes de apresentar a solução.", "fala": "O que esses problemas têm custado para vocês no dia a dia?"}]$j$::jsonb, $j$[{"tipo": "Case", "titulo": "Troca de fornecedor sem interrupção"}]$j$::jsonb, 2),
  ('pediram-desconto', 'Pediram desconto', 'preco', 6, 'percent', 'Se eu conseguir esse valor, o que você consegue me confirmar hoje?', 'Dar desconto sem contrapartida e na primeira pergunta.', $j$[{"nome": "Troca", "cliente": "Faz um desconto e eu fecho.", "faca": "Só conceda em troca de algo: prazo, volume ou indicação.", "fala": "Consigo avaliar com meu gestor se fecharmos o contrato anual. Isso funciona para vocês?"}, {"nome": "Sem contrapartida", "cliente": "Dá um desconto, por favor.", "faca": "Volte ao valor entregue antes de falar em número.", "fala": "Antes de falar de valor, deixa eu confirmar o que você mais precisa que a solução entregue?"}]$j$::jsonb, $j$[{"tipo": "Regra", "titulo": "Alçada de desconto por cargo"}]$j$::jsonb, 3),
  ('concorrente-na-mesa', 'Concorrente na mesa', 'concorrentes', 4, 'shield', 'O que você mais gostou na proposta deles?', 'Criticar o concorrente pelo nome.', $j$[{"nome": "Preço", "cliente": "Eles são mais baratos.", "faca": "Compare o que está incluído, sem desmerecer o outro.", "fala": "Posso te mostrar lado a lado o que cada proposta inclui?"}, {"nome": "Funcionalidade", "cliente": "Eles têm um recurso que vocês não têm.", "faca": "Entenda se o recurso resolve um problema real dele.", "fala": "Como você usaria esse recurso no dia a dia?"}]$j$::jsonb, $j$[{"tipo": "Tabela", "titulo": "Comparativo com concorrentes"}]$j$::jsonb, 4),
  ('nao-e-prioridade', 'Não é prioridade agora', 'objecoes', 3, 'clock', 'O que está ocupando o primeiro lugar da lista de vocês hoje?', 'Insistir em urgência que o cliente não sente.', $j$[{"nome": "Outra prioridade", "cliente": "Estamos focados em outra coisa.", "faca": "Ligue a sua solução à prioridade dele, se houver relação.", "fala": "Como isso que vocês estão priorizando se conecta com o que conversamos?"}, {"nome": "Sem impacto percebido", "cliente": "Não está doendo tanto.", "faca": "Volte ao impacto do problema e peça para ele estimar o custo.", "fala": "Se nada mudar nos próximos seis meses, o que acontece?"}]$j$::jsonb, $j$[]$j$::jsonb, 5)
on conflict (id) do nothing;

-- ---------- Calendário (editores e supervisores lançam; vendedores só veem) ----------
create or replace function public.eh_gestao()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and papel in ('gestor','supervisor'));
$$;

create table if not exists public.eventos (
  id uuid primary key default gen_random_uuid(),
  data date not null,
  titulo text not null check (char_length(titulo) between 1 and 120),
  descricao text check (descricao is null or char_length(descricao) <= 1000),
  cor text not null default 'lav' check (cor in ('lav','primary','sky','teal','mint','lime','yellow','peach','coral','pink','lilac','gray')),
  criado_por uuid default auth.uid() references auth.users(id) on delete set null,
  criado_em timestamptz not null default now()
);
create index if not exists eventos_data_idx on public.eventos (data);
alter table public.eventos enable row level security;
drop policy if exists eventos_ver on public.eventos;
drop policy if exists eventos_inserir on public.eventos;
drop policy if exists eventos_alterar on public.eventos;
drop policy if exists eventos_apagar on public.eventos;
create policy eventos_ver on public.eventos for select to authenticated using (true);
create policy eventos_inserir on public.eventos for insert to authenticated with check (public.eh_gestao());
create policy eventos_alterar on public.eventos for update to authenticated using (public.eh_gestao()) with check (public.eh_gestao());
create policy eventos_apagar on public.eventos for delete to authenticated using (public.eh_gestao());
grant select, insert, update, delete on public.eventos to authenticated;
grant execute on function public.eh_gestao() to authenticated;

-- ===== Organograma =====
-- Dados das pessoas (inseridos à parte, pelo SQL Editor) e a chave que abre fotos.bin (guardada só no banco).
create table if not exists public.org_pessoas(id text primary key,nome text not null,area text,cargo text,tipo text not null check (tipo in ('socio','lider','membro')),lider text,ordem int not null);
create table if not exists public.org_config(chave text primary key,valor text not null);
alter table public.org_pessoas enable row level security;
alter table public.org_config enable row level security;
create policy org_pessoas_ver on public.org_pessoas for select to authenticated using (true);
create policy org_config_ver on public.org_config for select to authenticated using (true);
revoke all on public.org_pessoas, public.org_config from anon;
revoke all on public.org_pessoas, public.org_config from authenticated;
grant select on public.org_pessoas, public.org_config to authenticated;

-- ===== Estratégias do Playbook =====
create table if not exists public.estrategias(id text primary key,nome text not null,ordem int not null default 0);
alter table public.estrategias enable row level security;
create policy estrategias_ver on public.estrategias for select to authenticated using (true);
revoke all on public.estrategias from anon;
revoke all on public.estrategias from authenticated;
grant select on public.estrategias to authenticated;
alter table public.situacoes add column if not exists estrategia text references public.estrategias(id) on update cascade on delete set null;
-- as 9 estratégias foram inseridas pelo SQL Editor (nomes e ordem em public.estrategias)


-- Repositório: links de sites e sistemas (abrem em nova aba)
create table if not exists public.repo_links (
  id serial primary key,
  grupo text not null check (grupo in ('vpn','fora')),
  nome text not null,
  url text not null,
  ordem int not null default 0
);
alter table public.repo_links enable row level security;
drop policy if exists repo_links_ler on public.repo_links;
create policy repo_links_ler on public.repo_links for select to authenticated using (true);
revoke all on public.repo_links from anon, authenticated;
grant select on public.repo_links to authenticated;
revoke all on sequence public.repo_links_id_seq from anon, authenticated;

-- Organograma: data de admissão e trajetória (dados vêm da planilha; os inserts não ficam neste arquivo)
alter table public.org_pessoas add column if not exists admissao date;
create table if not exists public.org_trajetoria(
  id serial primary key,
  pessoa text not null references public.org_pessoas(id) on delete cascade,
  data date not null,
  cargo text not null,
  tipo text not null check (tipo in ('admissao','subida','troca')),
  ordem int not null
);
alter table public.org_trajetoria enable row level security;
drop policy if exists org_trajetoria_ver on public.org_trajetoria;
create policy org_trajetoria_ver on public.org_trajetoria for select to authenticated using (true);
revoke all on public.org_trajetoria from anon, authenticated;
grant select on public.org_trajetoria to authenticated;
revoke all on sequence public.org_trajetoria_id_seq from anon, authenticated;

-- Repositório em pastas: categoria de cada link "fora" da rede Vivo
alter table public.repo_links add column if not exists categoria text;

-- Materiais: links para arquivos do Drive, organizados por pasta/subpasta
create table if not exists public.repo_materiais (id bigint generated always as identity primary key, pasta text not null, subpasta text, pasta_ordem int not null default 0, nome text not null, url text not null, tipo text not null default 'arq', ordem int not null default 0);
alter table public.repo_materiais enable row level security;
drop policy if exists repo_materiais_ler on public.repo_materiais;
create policy repo_materiais_ler on public.repo_materiais for select to authenticated using (true);
revoke all on public.repo_materiais from anon, authenticated;
grant select on public.repo_materiais to authenticated;
revoke all on sequence public.repo_materiais_id_seq from anon, authenticated;

-- Categorias de cada estratégia (dez/2026): Cadência, Mensagens padrões, Roteiro, Principais objeções, Meta e conversão
update public.categorias set nome='Principais objeções', icone='shield', ordem=3 where id='objecoes';
insert into public.categorias (id,nome,icone,ordem) values ('cadencia','Cadência','clock',0),('mensagens','Mensagens padrões','chat',1),('roteiro','Roteiro','file',2),('meta','Meta e conversão','percent',4) on conflict (id) do update set nome=excluded.nome, icone=excluded.icone, ordem=excluded.ordem;
update public.situacoes set categoria='objecoes' where categoria in ('preco','concorrentes','proposta');
delete from public.categorias where id in ('preco','concorrentes','proposta');

-- Ordem das categorias de cada estratégia (dez/2026): Meta e conversão passa a ser a primeira
update public.categorias set ordem = case id when 'meta' then 0 when 'cadencia' then 1 when 'mensagens' then 2 when 'roteiro' then 3 when 'objecoes' then 4 end where id in ('meta','cadencia','mensagens','roteiro','objecoes');

-- Reorganização dos materiais (dados): 13 pastas, subpastas padronizadas
-- (Books, Regras e tabelas, Passo a passo, Primeiros passos, Manuais guias e FAQ, Apresentações, Imagens e vídeos, Vídeos...).
-- Aplicada por UPDATE em repo_materiais (pasta, subpasta, pasta_ordem, ordem) por id; sem mudança de estrutura.
