/* Playbook de Vendas Flex.
   O conteúdo e o login ficam no Supabase. Este arquivo só desenha as telas e conversa com ele. */
(function () {
  'use strict';
  var CFG = window.PLAYBOOK_CONFIG || {};
  var ICONS = ['dollar', 'clock', 'brief', 'percent', 'shield', 'file', 'chat', 'star'];
  var ICON_NAMES = { dollar: 'Cifrão (preço)', clock: 'Relógio (tempo)', brief: 'Maleta (fornecedor)', percent: 'Porcentagem (desconto)', shield: 'Escudo (concorrente)', file: 'Documento (proposta)', chat: 'Balão (conversa)', star: 'Estrela (case)' };

  var sb = window.supabase.createClient(CFG.url, CFG.key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });

  var S = { estOpen: {}, booted: false, user: null, situacoes: [], categorias: [], estrategias: [], links: [], etapas: [], counts: {}, draft: null, openSet: {}, q: '', act: 0, loginMsg: '', loginEmail: '', busy: false, loadError: '' };

  /* ---------- utilitários ---------- */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function ic(n, cls) { var k = ICONS.concat(['search', 'check', 'arrow', 'home', 'route', 'clip', 'edit', 'plus', 'eye', 'lock', 'mail', 'menu', 'down', 'up', 'copy', 'trash', 'book', 'cal', 'org', 'bulb']).indexOf(n) > -1 ? n : 'chat'; return '<svg class="i ' + esc(cls || '') + '" aria-hidden="true"><use href="#' + k + '"/></svg>'; }
  function slug(t) { return norm(t).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'situacao'; }
  function isEditor() { return S.user && S.user.papel === 'gestor'; }
  function papelLabel(editorTxt) {
    if (isEditor()) return editorTxt || 'Editor';
    return S.user && S.user.papel === 'supervisor' ? 'Supervisor' : 'Vendedor';
  }
  function sit(id) { return S.situacoes.filter(function (s) { return s.id === id; })[0]; }
  function est(id) { return S.estrategias.filter(function (e) { return e.id === id; })[0] || null; }
  function cat(id) { return S.categorias.filter(function (c) { return c.id === id; })[0] || { id: id, nome: id, icone: 'chat' }; }
  function etapa(n) { return S.etapas.filter(function (e) { return e.n === +n; })[0]; }
  function count(id) { return S.counts[id] || 0; }
  function toast(msg) { var t = document.getElementById('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove('on'); }, 3200); }
  function go(h) { if (location.hash === h) render(); else location.hash = h; }

  function friendly(err) {
    var m = String((err && (err.message || err.msg)) || err || '');
    var code = String((err && err.code) || '');
    if ((err && err.status === 429) || /rate.?limit|too many/i.test(m + code)) return 'Muitas pessoas tentando ao mesmo tempo. Espere alguns segundos e tente de novo.';
    if (/invalid login credentials|invalid_credentials/i.test(m + code)) return 'E-mail ou senha incorretos.';
    if (/not confirmed|email_not_confirmed/i.test(m + code)) return 'Esta conta ainda não foi liberada. Fale com o seu gestor.';
    if (/failed to fetch|networkerror|load failed|network/i.test(m)) return 'Sem conexão com o servidor. Confira a internet e tente de novo.';
    if (/row-level security|permission denied/i.test(m)) return 'Você não tem permissão para fazer isso.';
    if (/reauth|recent login|same password|should be different/i.test(m)) return 'Por segurança, saia, entre de novo e tente outra vez. A nova senha também precisa ser diferente da atual.';
    return 'Algo deu errado. Tente de novo; se continuar, fale com o seu gestor.';
  }

  /* ---------- dados ---------- */
  async function loadAll() {
    var ses = (await sb.auth.getSession()).data.session;
    if (!ses) throw new Error('sem sessão');
    var uid = ses.user.id;
    var r = await Promise.all([
      sb.from('profiles').select('id,email,nome,papel').eq('id', uid).maybeSingle(),
      sb.from('categorias').select('*').order('ordem'),
      sb.from('etapas').select('*').order('n'),
      sb.from('situacoes').select('*').order('ordem').order('titulo'),
      sb.rpc('contagem_consultas'),
      sb.from('estrategias').select('*').order('ordem'),
      sb.from('repo_links').select('*').order('ordem'),
      sb.from('repo_materiais').select('*').order('ordem')
    ]);
    var matR = r.pop();
    var linkR = r.pop();
    var estR = r.pop();
    for (var i = 0; i < r.length; i++) if (r[i].error) throw r[i].error;
    if (!r[0].data) { var e = new Error('perfil não encontrado'); e.perfil = true; throw e; }
    S.user = r[0].data;
    S.estrategias = (estR && estR.data) || [];
    S.links = (linkR && linkR.data) || [];
    S.mats = (matR && matR.data) || [];
    S.categorias = r[1].data || [];
    S.etapas = r[2].data || [];
    S.situacoes = r[3].data || [];
    S.counts = {};
    (r[4].data || []).forEach(function (x) { S.counts[x.situacao_id] = Number(x.total); });
  }
  function resetState() { S.estOpen = {}; S.lastE = ''; S.user = null; S.situacoes = []; S.categorias = []; S.estrategias = []; S.links = []; S.mats = []; S.etapas = []; S.counts = {}; S.draft = null; S.openSet = {}; S.q = ''; }

  /* ---------- peças ---------- */
  function sidebar(active, sub) {
    var h = '<aside class="sb" aria-label="Menu">' +
      '<div class="brand brandB"><img class="brandlogo" src="logo-flex.png" alt="Flex Soluções"><div class="brandrow"><div class="logo" title="' + esc(S.user.nome) + '">' + esc((S.user.nome || S.user.email || '?').trim().charAt(0).toUpperCase()) + '</div><span>Portal Flex</span></div></div>';
    h += '<button class="sbsearch" data-act="focus-search">' + ic('search') + 'Buscar situação…</button>' +
      '<a class="nav ' + (active === 'cal' ? 'on' : '') + '" href="#/calendario">' + ic('cal') + 'Calendário</a>';
    var inPb = /^cat:|^home$|^book$|^est:/.test(active) || !!sub;
    var pbOpen = S.pbOpen === undefined ? inPb : S.pbOpen;
    var rotOpen = S.rotOpen === undefined ? /^rot:/.test(active) : S.rotOpen;
    var curE = (/^est:/.test(active) ? active.split(':')[1] : (sub && sub.estrategia)) || '';
    var curC = /^est:[^:]+:/.test(active) ? active.split(':')[2] : '';
    h += '<button class="nav pbtn ' + (inPb && !pbOpen ? 'on' : '') + (inPb ? ' inpb' : '') + '" data-act="toggle-pb" aria-expanded="' + (pbOpen ? 'true' : 'false') + '">' + ic('book') + 'Playbook<span class="chev ' + (pbOpen ? 'up' : '') + '">' + ic('down') + '</span></button>' +
      '<div class="pbbody" ' + (pbOpen ? '' : 'hidden') + '>' +
      '<a class="nav ' + (active === 'home' ? 'on' : '') + '" href="#/">' + ic('home') + 'Início</a>' +
      '<a class="nav ' + (active === 'book' ? 'on' : '') + '" href="#/book-objecoes">' + ic('chat') + 'Book de objeções</a>';
    if (curE !== S.lastE) { if (curE) delete S.estOpen[curE]; S.lastE = curE; }
    S.estrategias.forEach(function (e) {
      var open = S.estOpen[e.id] === undefined ? e.id === curE : !!S.estOpen[e.id];
      h += '<a class="nav est ' + (e.id === curE ? 'cur' : '') + '" href="#/estrategia/' + esc(e.id) + '">' + ic('route') + '<span class="et">' + esc(e.nome) + '</span><span class="chev ' + (open ? 'up' : '') + '" role="button" tabindex="0" data-act="toggle-est" data-e="' + esc(e.id) + '" aria-label="Mostrar itens de ' + esc(e.nome) + '" aria-expanded="' + (open ? 'true' : 'false') + '">' + ic('down') + '</span></a>';
      h += '<div class="sbsub2" ' + (open ? '' : 'hidden') + '>';
      S.categorias.forEach(function (c) {
        var list = S.situacoes.filter(function (x) { return x.estrategia === e.id && x.categoria === c.id; });
        h += '<a class="' + (curC === c.id && e.id === curE ? 'on' : '') + '" href="#/estrategia/' + esc(e.id) + '/' + esc(c.id) + '">' + ic(c.icone) + '<span class="sn">' + esc(c.nome) + '</span><span class="cnt">' + list.length + '</span></a>';
        if (sub && sub.estrategia === e.id && sub.categoria === c.id) list.forEach(function (x) { h += '<a class="sit ' + (x.id === sub.id ? 'on' : '') + '" href="#/situacao/' + esc(x.id) + '">' + esc(x.titulo) + '</a>'; });
      });
      h += '</div>';
    });
    h += '</div>' +
      '<button class="nav pbtn" data-act="toggle-rot" aria-expanded="' + (rotOpen ? 'true' : 'false') + '">' + ic('clock') + 'Rotina<span class="chev ' + (rotOpen ? 'up' : '') + '">' + ic('down') + '</span></button>' +
      '<div class="pbbody" ' + (rotOpen ? '' : 'hidden') + '>' +
      '<a class="nav ' + (active === 'rot:g' ? 'on' : '') + '" href="#/rotina/gestao">' + ic('brief') + 'Gestão</a>' +
      '<a class="nav ' + (active === 'rot:f' ? 'on' : '') + '" href="#/rotina/forca">' + ic('chat') + 'Força de vendas</a></div>' +
      '<a class="nav ' + (active === 'prop' ? 'on' : '') + '" href="#/proposta">' + ic('dollar') + 'Gerador de proposta</a>' +
      '<a class="nav ' + (active === 'org' ? 'on' : '') + '" href="#/organograma">' + ic('org') + 'Organograma</a>' +
      '<a class="nav ' + (active === 'bib' ? 'on' : '') + '" href="#/repositorio">' + ic('clip') + 'Repositório</a>' +
      (isEditor() ? '<a class="nav ' + (active === 'ideias' ? 'on' : '') + '" href="#/ideias">' + ic('bulb') + 'Ideias</a>' : '');
    if (isEditor()) h += '<div class="grp">Gestão</div><a class="nav ' + (active === 'novo' ? 'on' : '') + '" href="#/editar/novo">' + ic('plus') + 'Nova situação</a>';
    h += '<div class="spacer"></div>' +
      '<div class="user"><a href="#/conta" title="Minha conta"><div class="avatar" style="' + (isEditor() ? 'background:var(--mint)' : '') + '">' + esc((S.user.nome || '?').charAt(0).toUpperCase()) + '</div><div><b>' + esc(S.user.nome) + '</b><span>' + papelLabel('Editor') + '</span></div></a><button class="out" data-act="logout">Sair</button></div>' +
      '</aside>';
    return h;
  }
  function bottomNav(active) {
    function a(h, i, t, on) { return '<a href="' + h + '" class="' + (on ? 'on' : '') + '"><span class="p">' + ic(i) + '</span>' + t + '</a>'; }
    var first = S.categorias[0] ? S.categorias[0].id : 'objecoes';
    return '<nav class="bnav" aria-label="Navegação">' + a('#/calendario', 'cal', 'Calendário', active === 'cal') + a('#/', 'book', 'Playbook', /^cat|^est:|^home$/.test(active)) + a('#/rotina/forca', 'clock', 'Rotina', /^rot:/.test(active)) + a('#/proposta', 'dollar', 'Proposta', active === 'prop') + a('#/repositorio', 'clip', 'Repositório', active === 'bib') + '</nav>';
  }
  function layout(active, sub, inner) {
    return '<div class="shell">' + sidebar(active, sub) + '<div class="scrim" data-act="close-menu"></div><main id="main">' + inner + '</main></div>' + bottomNav(active);
  }
  function firstName() { return String(S.user.nome || '').split(' ')[0]; }
  /* menu recolhido: abre ao passar o mouse na faixa de ícones e fecha ao tirar o mouse do menu */
  var HV = { lock: false, tin: null, tout: null };
  function hoverOk() { return window.matchMedia && matchMedia('(hover:hover) and (min-width:981px)').matches; }
  document.addEventListener('mousemove', function (e) { if (HV.lock && e.clientX > 90) HV.lock = false; });
  document.addEventListener('mouseover', function (e) {
    if (!hoverOk() || !e.target.closest) return;
    if (e.target.closest('.sb')) {
      clearTimeout(HV.tout);
      if (!HV.lock && !document.body.classList.contains('menu')) { clearTimeout(HV.tin); HV.tin = setTimeout(function () { if (!HV.lock) document.body.classList.add('menu'); }, 120); }
    }
  });
  document.addEventListener('mouseout', function (e) {
    if (!hoverOk() || !e.target.closest) return;
    var to = e.relatedTarget;
    if (e.target.closest('.sb') && !(to && to.closest && to.closest('.sb'))) {
      clearTimeout(HV.tin); clearTimeout(HV.tout); HV.tout = setTimeout(function () { document.body.classList.remove('menu'); }, 220);
    }
  });
  function topbar(extra) {
    return '<div class="top"><button class="menubtn" data-act="open-menu" aria-label="Abrir menu">' + ic('menu') + '</button><span>Olá, <b>' + esc(firstName()) + '</b></span><span></span></div>';
  }

  /* ---------- telas ---------- */
  function vHome() {
    var quick = S.situacoes.slice(0, 5).map(function (s, i) {
      return '<a class="qc" href="#/situacao/' + esc(s.id) + '"><span class="dot c' + (i % 4) + '">' + ic(s.icone) + '</span>' + esc(s.titulo) + '</a>';
    }).join('');
    var anyCount = S.situacoes.some(function (s) { return count(s.id) > 0; });
    var top = S.situacoes.slice().sort(function (a, b) { return count(b.id) - count(a.id); }).slice(0, 3).map(function (s, i) {
      return '<a class="mc" href="#/situacao/' + esc(s.id) + '"><div class="ico c' + (i % 4) + '">' + ic(s.icone) + '</div><div><b>' + esc(s.titulo) + '</b><small>' + esc(cat(s.categoria).nome) + (count(s.id) ? ' · ' + count(s.id) + ' consultas' : '') + '</small></div></a>';
    }).join('');
    var inner = '<div class="view">' + topbar() +
      '<h1 class="big">O que o cliente acabou de dizer?</h1><p class="sub">Digite ou escolha. A resposta aparece na hora, em poucos passos.</p>' +
      '<div class="searchwrap"><label class="search">' + ic('search') + '<input id="q" type="search" autocomplete="off" placeholder="Digite o que ele disse…" value="' + esc(S.q) + '" aria-label="Buscar situação"></label><div id="results"></div></div>' +
      '<div class="quick stag">' + quick + '<a class="qc more" href="#/estrategia/' + esc((S.estrategias[0] || {}).id || '') + '">Ver todas as situações</a></div>' +
      (S.situacoes.length ? '<div class="sec"><div class="sechead"><h2>' + (anyCount ? 'Mais consultadas nos últimos 30 dias' : 'Para começar') + '</h2></div><div class="cards3 stag">' + top + '</div></div>' : '') +
      '</div>';
    return layout('home', null, inner);
  }

  function pathHtml(s) {
    return (s.caminhos || []).map(function (c, i) {
      var id = s.id + ':' + i, open = S.openSet[id];
      return '<div class="acc ' + (open ? 'open' : '') + '">' +
        '<button class="h c' + (i % 4) + '" data-act="toggle" data-id="' + esc(id) + '" aria-expanded="' + (open ? 'true' : 'false') + '"><span>' + esc(c.nome) + '</span>' + ic('down') + '</button>' +
        '<div class="panel"><div><div class="pin">' +
        '<p class="said">“' + esc(c.cliente) + '”</p>' +
        '<div class="do"><b>Faça</b>' + esc(c.faca) + '</div>' +
        (c.fala ? '<div class="say"><div><b>Fala sugerida</b><p>' + esc(c.fala) + '</p></div><button class="btn sm sec" data-act="copy" data-t="' + esc(c.fala) + '">' + ic('copy') + 'Copiar</button></div>' : '') +
        '</div></div></div></div>';
    }).join('');
  }
  function vSituacao(id) {
    var s = sit(id);
    if (!s) return layout('', null, '<div class="view">' + topbar() + '<h1 class="big">Situação não encontrada</h1><a class="btn" href="#/">Voltar ao início</a></div>');
    var e = etapa(s.etapa), c = cat(s.categoria);
    var mats = (s.materiais || []).map(function (m) { return '<button class="mat" data-act="mat" data-t="' + esc(m.titulo) + '">' + ic(m.tipo === 'Case' ? 'star' : 'file') + esc(m.titulo) + '<small>' + esc(m.tipo) + '</small></button>'; }).join('') || '<p class="sub" style="font-size:15px;margin-top:8px">Nenhum material ligado a esta situação ainda.</p>';
    var inner = '<div class="view"><div class="top"><button class="menubtn" data-act="open-menu" aria-label="Abrir menu">' + ic('menu') + '</button><div class="crumb" style="margin:0">' + (est(s.estrategia) ? '<a href="#/estrategia/' + esc(s.estrategia) + '">' + esc(est(s.estrategia).nome) + '</a> › <a href="#/estrategia/' + esc(s.estrategia) + '/' + esc(c.id) + '">' + esc(c.nome) + '</a>' : '<a href="#/categoria/' + esc(c.id) + '">' + esc(c.nome) + '</a>') + ' › <b>' + esc(s.titulo) + '</b></div><span></span></div>' +
      '<div class="sithead" style="margin-top:18px"><div class="ico">' + ic(s.icone) + '</div><h1>' + esc(s.titulo) + '</h1><span class="tag">' + esc(c.nome) + '</span>' +
      '<div class="acts">' + (isEditor() ? '<a class="btn sec" href="#/editar/' + esc(s.id) + '">' + ic('edit') + 'Editar</a>' : '') + '</div></div>' +
      '<div class="sitgrid"><div class="stag">' +
      '<div class="root"><span class="lbl">Pergunte primeiro</span><p>“' + esc(s.pergunta) + '”</p></div>' +
      '<div class="ask">E o cliente responde…</div>' + pathHtml(s) +
      (s.evite ? '<div class="avoid"><b>Evite:</b> ' + esc(s.evite) + '</div>' : '') +
      '</div><div class="side">' +
      '<div class="box"><span class="lbl">Provas e materiais</span>' + mats + '</div></div></div></div>';
    return layout(est(s.estrategia) ? 'est:' + s.estrategia + ':' + s.categoria : 'cat:' + s.categoria, s, inner);
  }

  function vEstrategia(eid, cid) {
    var e = est(eid);
    if (!e) return vHome();
    var cats = cid ? S.categorias.filter(function (c) { return c.id === cid; }) : S.categorias;
    var total = S.situacoes.filter(function (x) { return x.estrategia === e.id; }).length;
    var body = cats.map(function (c, k) {
      var list = S.situacoes.filter(function (x) { return x.estrategia === e.id && x.categoria === c.id; });
      var rows = list.map(function (x, i) { return '<a class="row" href="#/situacao/' + esc(x.id) + '"><div class="ico c' + ((i + k) % 4) + '">' + ic(x.icone) + '</div><div><b>' + esc(x.titulo) + '</b><small>“' + esc(x.pergunta) + '”</small></div>' + ic('arrow', 'arrow') + '</a>'; }).join('');
      return '<div class="secg"><div class="sech">' + ic(c.icone) + '<b>' + esc(c.nome) + '</b><span class="cnt">' + list.length + '</span></div>' + (rows ? '<div class="list stag">' + rows + '</div>' : '<p class="empty">Nenhuma situação ainda.</p>') + '</div>';
    }).join('');
    var crumb = '<div class="crumb" style="margin-top:14px">Playbook › ' + (cid ? '<a href="#/estrategia/' + esc(e.id) + '">' + esc(e.nome) + '</a> › <b>' + esc(cats[0] ? cats[0].nome : '') + '</b>' : '<b>' + esc(e.nome) + '</b>') + '</div>';
    return layout('est:' + e.id + (cid ? ':' + cid : ''), null, '<div class="view">' + topbar() + crumb + '<h1 class="big" style="font-size:clamp(26px,3.4vw,40px)">' + esc(e.nome) + '</h1><p class="sub">' + (cid ? esc(cats[0] ? cats[0].nome : '') : total + ' situações nesta estratégia') + '. Escolha a que mais se parece com o que o cliente disse.</p>' + body + '</div>');
  }

  function vCategoria(id) {
    var c = cat(id), list = S.situacoes.filter(function (s) { return s.categoria === id; });
    var rows = list.map(function (s, i) {
      return '<a class="row" href="#/situacao/' + esc(s.id) + '"><div class="ico c' + (i % 4) + '">' + ic(s.icone) + '</div><div><b>' + esc(s.titulo) + '</b><small>“' + esc(s.pergunta) + '”</small></div>' + ic('arrow', 'arrow') + '</a>';
    }).join('') || '<p class="sub">Nenhuma situação nesta categoria ainda.</p>';
    return layout('cat:' + id, null, '<div class="view">' + topbar() + '<h1 class="big" style="font-size:clamp(28px,3.6vw,42px)">' + esc(c.nome) + '</h1><p class="sub">' + list.length + ' situações. Escolha a que mais se parece com o que o cliente disse.</p><div class="list stag">' + rows + '</div></div>');
  }

  function vIdeias(sub) {
    var rows = [];
    S.situacoes.forEach(function (s) { (s.materiais || []).forEach(function (m) { rows.push({ m: m, s: s }); }); });
    if (sub === 'materiais') {
      var list = rows.length ? '<div class="list stag">' + rows.map(function (r, i) { return '<a class="row" href="#/situacao/' + esc(r.s.id) + '"><div class="ico c' + (i % 4) + '">' + ic(r.m.tipo === 'Case' ? 'star' : 'file') + '</div><div><b>' + esc(r.m.titulo) + '</b><small>' + esc(r.m.tipo) + ' · usado em “' + esc(r.s.titulo) + '”</small></div>' + ic('arrow', 'arrow') + '</a>'; }).join('') + '</div>' : '<p class="empty">Nenhum material ligado às situações ainda.</p>';
      return layout('ideias', null, '<div class="view">' + topbar() + '<div class="crumb" style="margin-top:14px"><a href="#/ideias">Ideias</a> › <b>Materiais das situações</b></div><h1 class="big" style="font-size:clamp(28px,3.6vw,42px)">Materiais das situações</h1><p class="sub">Materiais ligados a cada situação.</p>' + list + '</div>');
    }
    var pasta = function (href, t, d, n) { return '<a class="fd" href="' + href + '"><span class="fi">' + LK_FOLDER + '</span><span class="ft"><b>' + t + '</b><small>' + d + '</small></span><span class="cnt">' + n + '</span></a>'; };
    return layout('ideias', null, '<div class="view">' + topbar() + '<h1 class="big" style="font-size:clamp(28px,3.6vw,42px)">Ideias <span class="ideiatag">' + ic('lock') + 'SÓ EDITORES</span></h1><p class="sub">Coisas que ainda não vamos usar, guardadas aqui para não se perderem.</p>' +
      '<div class="fg">' + pasta('#/etapas', 'Etapas do funil', 'Trilha da venda · ' + esc(S.etapas.slice(0, 3).map(function (e) { return e.nome; }).join(', ')) + '…', S.etapas.length) +
      pasta('#/ideias/materiais', 'Materiais das situações', 'Materiais ligados a cada situação', rows.length) + '</div>' +
      '<p class="sub" style="font-size:14px;margin-top:22px">As pessoas que não são editoras não veem esta aba no menu.</p></div>');
  }
  function vEtapas() {
    var cards = S.etapas.map(function (e, i) {
      var n = S.situacoes.filter(function (s) { return s.etapa === e.n; }).length;
      return '<a class="etcard" href="#/etapa/' + e.n + '"><div class="n c' + (i % 4) + '">' + e.n + '</div><b>' + esc(e.nome) + '</b><p>' + esc(e.objetivo) + '</p><span class="tag" style="align-self:flex-start">' + n + ' situações</span></a>';
    }).join('');
    return layout('ideias', null, '<div class="view">' + topbar() + '<div class="crumb" style="margin-top:14px"><a href="#/ideias">Ideias</a> › <b>Etapas do funil</b></div><h1 class="big" style="font-size:clamp(28px,3.6vw,42px)">Trilha da venda</h1><p class="sub">Etapas da venda. Em cada uma: o objetivo, o que perguntar e quando avançar.</p><div class="etgrid stag">' + cards + '</div></div>');
  }
  function vEtapa(n) {
    var e = etapa(n);
    if (!e) return vEtapas();
    var list = S.situacoes.filter(function (s) { return s.etapa === e.n; });
    var rows = list.map(function (s, i) { return '<a class="row" href="#/situacao/' + esc(s.id) + '"><div class="ico c' + (i % 4) + '">' + ic(s.icone) + '</div><div><b>' + esc(s.titulo) + '</b><small>' + esc(cat(s.categoria).nome) + '</small></div>' + ic('arrow', 'arrow') + '</a>'; }).join('') || '<p class="sub">Nenhuma situação ligada a esta etapa ainda.</p>';
    var prev = etapa(e.n - 1), next = etapa(e.n + 1);
    var inner = '<div class="view">' + topbar() + '<div class="crumb" style="margin-top:14px"><a href="#/ideias">Ideias</a> › <a href="#/etapas">Etapas do funil</a> › <b>' + esc(e.nome) + '</b></div>' +
      '<div class="sithead"><div class="ico c' + ((e.n - 1) % 4) + '" style="font-weight:800;font-size:24px;color:var(--icon)">' + e.n + '</div><h1>' + esc(e.nome) + '</h1></div>' +
      '<div class="sitgrid"><div class="stag"><div class="root"><span class="lbl">Objetivo</span><p>' + esc(e.objetivo) + '</p></div>' +
      '<div class="box" style="margin-top:16px"><span class="lbl">Perguntas para fazer</span><div class="qlist">' + (e.perguntas || []).map(function (q) { return '<div>“' + esc(q) + '”</div>'; }).join('') + '</div></div>' +
      '<div class="note" style="margin-top:16px"><b>Avance quando:</b> ' + esc(e.avance) + '</div>' +
      '<div class="sechead" style="margin-top:28px"><h2>Situações desta etapa</h2></div><div class="list" style="margin-top:0">' + rows + '</div></div>' +
      '<div class="side"><div class="box"><span class="lbl">Navegar</span>' +
      (prev ? '<a class="mat" href="#/etapa/' + prev.n + '">' + ic('arrow') + 'Anterior: ' + esc(prev.nome) + '</a>' : '') +
      (next ? '<a class="mat" href="#/etapa/' + next.n + '">' + ic('arrow') + 'Próxima: ' + esc(next.nome) + '</a>' : '') + '</div></div></div></div>';
    return layout('ideias', null, inner);
  }


  /* ---------- calendário ---------- */
  var MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  var DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab'];
  var CORES = ['lav', 'primary', 'sky', 'teal', 'mint', 'lime', 'yellow', 'peach', 'coral', 'pink', 'lilac', 'gray'];
  var CORES_NOME = { lav: 'Lavanda', primary: 'Roxo', sky: 'Céu', teal: 'Turquesa', mint: 'Menta', lime: 'Limão', yellow: 'Amarelo', peach: 'Pêssego', coral: 'Coral', pink: 'Rosa', lilac: 'Orquídea', gray: 'Cinza' };
  function isGestao() { return !!S.user && (S.user.papel === 'gestor' || S.user.papel === 'supervisor'); }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function calInit() { if (!S.cal) { var t = new Date(); S.cal = { y: t.getFullYear(), m: t.getMonth(), eventos: [], key: '', err: '', modal: null }; } return S.cal; }
  function calRange() {
    var c = S.cal, first = new Date(c.y, c.m, 1), start = new Date(c.y, c.m, 1 - first.getDay());
    var last = new Date(c.y, c.m + 1, 0), weeks = Math.ceil((first.getDay() + last.getDate()) / 7);
    var end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + weeks * 7 - 1);
    return { start: start, end: end, weeks: weeks };
  }
  function calLoad(force) {
    var c = S.cal, r = calRange(), key = ymd(r.start) + '_' + ymd(r.end);
    if (!force && c.key === key) return;
    c.key = key; c.err = '';
    sb.from('eventos').select('*').gte('data', ymd(r.start)).lte('data', ymd(r.end)).order('data').order('criado_em').then(function (res) {
      if (c.key !== key) return;
      if (res.error) { c.err = 'Não consegui carregar o calendário. Tente de novo.'; c.key = ''; }
      else c.eventos = res.data || [];
      if (location.hash === '#/calendario') rerenderKeepScroll();
    });
  }
  function calModalHtml() {
    var m = S.cal.modal; if (!m) return '';
    var ro = m.readonly, d = new Date(m.data + 'T12:00:00');
    var titleTxt = d.getDate() + ' de ' + MESES[d.getMonth()].toLowerCase() + ' de ' + d.getFullYear();
    var h = '<div class="mscrim" data-act="cal-close"></div><div class="mdlg" role="dialog" aria-modal="true" aria-label="Evento do calendário"><div class="mhead"><b>' + esc(titleTxt) + '</b><button class="mx" data-act="cal-close" aria-label="Fechar">×</button></div>';
    if (ro) {
      h += '<div class="evview"><span class="evdot ev-' + esc(m.cor) + '"></span><h3>' + esc(m.titulo) + '</h3></div>' + (m.descricao ? '<p class="sub" style="white-space:pre-wrap;margin-top:10px">' + esc(m.descricao) + '</p>' : '') +
        '<div class="mfoot"><button class="btn sec" data-act="cal-close">Fechar</button></div></div>';
      return h;
    }
    h += '<div class="field"><label for="evt">O que acontece</label><input class="inp" id="evt" maxlength="120" value="' + esc(m.titulo) + '" placeholder="Ex.: Reunião de time"></div>' +
      '<div class="field" style="margin-top:12px"><label for="evd">Detalhes (opcional)</label><textarea class="inp" id="evd" rows="3" maxlength="1000">' + esc(m.descricao || '') + '</textarea></div>' +
      '<div class="field" style="margin-top:12px"><label>Cor</label><div class="cores">' + CORES.map(function (k) { return '<button type="button" class="cor ev-' + k + (m.cor === k ? ' on' : '') + '" data-act="cal-cor" data-c="' + k + '" title="' + CORES_NOME[k] + '" aria-label="' + CORES_NOME[k] + '"></button>'; }).join('') + '</div></div>' +
      '<div class="mfoot">' + (m.id ? '<button class="btn ghost" data-act="cal-del">' + ic('trash') + 'Excluir</button>' : '') + '<span style="flex:1"></span><button class="btn sec" data-act="cal-close">Cancelar</button><button class="btn" data-act="cal-save">Salvar</button></div></div>';
    return h;
  }
  function vCalendario() {
    var c = calInit(), r = calRange(), hoje = ymd(new Date()), gest = isGestao();
    calLoad(false);
    var by = {};
    c.eventos.forEach(function (e) { (by[e.data] = by[e.data] || []).push(e); });
    var cells = '';
    for (var i = 0; i < r.weeks * 7; i++) {
      var d = new Date(r.start.getFullYear(), r.start.getMonth(), r.start.getDate() + i), k = ymd(d), fora = d.getMonth() !== c.m;
      cells += '<div class="cd' + (fora ? ' out' : '') + (d.getDay() === 0 || d.getDay() === 6 ? ' we' : '') + (k === hoje ? ' today' : '') + (gest ? ' can' : '') + '"' + (gest ? ' data-act="cal-day" data-d="' + k + '"' : '') + '><span class="dn">' + d.getDate() + '</span>' +
        (by[k] || []).map(function (e) { return '<button class="ev ev-' + esc(e.cor) + '" data-act="cal-ev" data-id="' + esc(e.id) + '" title="' + esc(e.titulo) + '">' + esc(e.titulo) + '</button>'; }).join('') + '</div>';
    }
    var inner = '<div class="view">' + topbar() +
      '<div class="calhead"><h1 class="big" style="font-size:clamp(28px,3.6vw,42px)">' + MESES[c.m] + ' <span class="yr">' + c.y + '</span></h1>' +
      '<div class="calnav"><button class="btn ghost sm" data-act="cal-prev" aria-label="Mês anterior">‹</button><button class="btn ghost sm" data-act="cal-today">Hoje</button><button class="btn ghost sm" data-act="cal-next" aria-label="Próximo mês">›</button></div></div>' +
      '<p class="sub">' + (gest ? 'Clique em um dia para adicionar algo, ou em um item para editar.' : 'Rotina e avisos lançados pela equipe.') + '</p>' +
      (c.err ? '<p class="sub" style="color:var(--avoid-ink);margin-top:8px">' + esc(c.err) + '</p>' : '') +
      '<div class="calgrid">' + DIAS.map(function (n) { return '<div class="dh">' + n + '</div>'; }).join('') + cells + '</div></div>' + calModalHtml();
    return layout('cal', null, inner);
  }
  function calShift(n) { var c = calInit(), d = new Date(c.y, c.m + n, 1); c.y = d.getFullYear(); c.m = d.getMonth(); c.modal = null; render(); }
  async function calSave() {
    var m = S.cal.modal, t = (document.getElementById('evt').value || '').trim(), ds = (document.getElementById('evd').value || '').trim();
    if (!t) { toast('Escreva o que acontece nesse dia.'); return; }
    var row = { data: m.data, titulo: t, descricao: ds || null, cor: m.cor };
    var res = m.id ? await sb.from('eventos').update(row).eq('id', m.id) : await sb.from('eventos').insert(row);
    if (res.error) { toast('Não consegui salvar. Tente de novo.'); return; }
    S.cal.modal = null; toast('Calendário atualizado.'); calLoad(true); rerenderKeepScroll();
  }
  async function calDelete() {
    var m = S.cal.modal; if (!m || !m.id) return;
    if (!window.confirm('Excluir este item do calendário?')) return;
    var res = await sb.from('eventos').delete().eq('id', m.id);
    if (res.error) { toast('Não consegui excluir. Tente de novo.'); return; }
    S.cal.modal = null; toast('Item excluído.'); calLoad(true); rerenderKeepScroll();
  }


  /* ---------- organograma ---------- */
  var ORG = { data: null, fotos: null, loading: false, z: 1 };
  function orgAreaCls(a) {
    var t = norm(a || '');
    if (t.indexOf('admin') > -1) return 'adm'; if (t.indexOf('comerc') > -1) return 'com'; if (t.indexOf('rh') > -1) return 'rh';
    if (t === 't.i' || t === 'ti') return 'ti'; if (t.indexOf('dado') > -1) return 'dad'; if (t.indexOf('qualid') > -1) return 'qua'; return 'com';
  }
  function orgAv(p, cls) {
    var f = ORG.fotos && ORG.fotos[p.id];
    var ini = esc((p.nome || '?').trim().charAt(0).toUpperCase());
    if (f) return '<div class="' + cls + '" style="background-image:url(data:image/jpeg;base64,' + f + ')"></div>';
    return '<div class="' + cls + '">' + ini + '</div>';
  }
  function vOrganograma() {
    return layout('org', null, '<div class="view"><button class="menubtn" data-act="open-menu" aria-label="Abrir menu" style="margin-bottom:12px">' + ic('menu') + '</button><div class="orgtop" id="orgtop"></div><div class="orgwrap" id="orgwrap"><div class="orgsizer" id="orgsizer"><div class="orgstage" id="orgstage"><p class="orgload">Carregando organograma…</p></div></div></div></div>');
  }
  async function orgBind() {
    var box = document.getElementById('orgstage'); if (!box) return;
    if (!ORG.data) {
      var r = await sb.from('org_pessoas').select('*').order('ordem');
      if (r.error || !r.data || !r.data.length) { box.innerHTML = '<p class="orgload">Não foi possível carregar o organograma agora. Tente de novo em instantes.</p>'; return; }
      ORG.data = r.data;
      try { var tr = await sb.from('org_trajetoria').select('*').order('pessoa').order('ordem'); ORG.traj = {}; (tr.data || []).forEach(function (t) { (ORG.traj[t.pessoa] = ORG.traj[t.pessoa] || []).push(t); }); } catch (e) { ORG.traj = {}; }
      try {
        var kr = await sb.from('org_config').select('valor').eq('chave', 'fotos_chave').maybeSingle();
        var hex = kr.data && kr.data.valor;
        if (hex) {
          var resp = await fetch('fotos.bin?v=1'); var buf = new Uint8Array(await resp.arrayBuffer());
          var kb = new Uint8Array(hex.match(/../g).map(function (h) { return parseInt(h, 16); }));
          var key = await crypto.subtle.importKey('raw', kb, 'AES-GCM', false, ['decrypt']);
          var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, key, buf.slice(12));
          ORG.fotos = JSON.parse(new TextDecoder().decode(pt));
        }
      } catch (e) { ORG.fotos = null; }
      try {
        var k2 = await sb.from('org_config').select('valor').eq('chave', 'fotos2_chave').maybeSingle();
        var hex2 = k2.data && k2.data.valor;
        if (hex2) {
          var r2 = await fetch('fotos2.bin?v=1'); var b2 = new Uint8Array(await r2.arrayBuffer());
          var key2 = await crypto.subtle.importKey('raw', new Uint8Array(hex2.match(/../g).map(function (h) { return parseInt(h, 16); })), 'AES-GCM', false, ['decrypt']);
          var p2 = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b2.slice(0, 12) }, key2, b2.slice(12))));
          ORG.fotos = Object.assign(ORG.fotos || {}, p2);
        }
      } catch (e) { /* sem fotos extras */ }
    }
    orgDraw();
    if (!ORG.bound) { ORG.bound = true; window.addEventListener('resize', function () { if (document.getElementById('orgstage') && document.getElementById('orgsv')) orgLines(); }); }
  }
  function orgDraw() {
    var box = document.getElementById('orgstage'); if (!box) return;
    var D = ORG.data, by = {};
    D.forEach(function (p) { (by[p.lider || ''] = by[p.lider || ''] || []).push(p); });
    function desc(n) { var c = by[n] || [], t = c.length; c.forEach(function (x) { t += desc(x.nome); }); return t; }
    var socios = D.filter(function (p) { return p.tipo === 'socio'; });
    function card(p, id) {
      var n = desc(p.nome), a = p.area || '';
      return '<div class="orgcard ' + (p.tipo === 'socio' ? 'soc ' : '') + 'a-' + orgAreaCls(a) + '" id="' + id + '" data-pid="' + esc(p.id) + '" tabindex="0" role="button">' + orgAv(p, 'oav big') + '<h3>' + esc(p.nome) + '</h3>' +
        (p.tipo === 'socio' ? '<p>' + esc(p.cargo || '') + '</p>' : '<span class="chip">' + esc(a) + '</span>') +
        (n ? '<div class="cnt"><b>' + n + '</b><span>no time</span></div>' : '') + '</div>';
    }
    function squad(p, id) {
      var m = by[p.nome] || []; if (!m.length) return '';
      return '<div class="orgsquad" id="' + id + '" data-lid="' + esc(p.id) + '"><div class="sh">SQUAD · ' + m.length + '</div><div class="mg">' +
        m.map(function (x, i) { return '<div class="m" data-pid="' + esc(x.id) + '" tabindex="0" role="button">' + orgAv(x, 'oav c' + (i % 4)) + '<span>' + esc(x.nome) + '</span></div>'; }).join('') + '</div></div>';
    }
    var h = '<svg class="orgsv" id="orgsv"></svg><div class="orgrow">', ids = [];
    socios.forEach(function (s, si) {
      var kids = by[s.nome] || [];
      h += '<div class="orggrp"><div class="orgpar">' + card(s, 's' + si) + '</div><div class="orgkids">';
      kids.forEach(function (k, ki) {
        var id = 'k' + si + '_' + ki, sq = squad(k, 'q' + si + '_' + ki);
        h += '<div class="orgcol">' + card(k, id) + (sq ? '<div class="orggap"></div>' + sq : '') + '</div>';
        ids.push([id, sq ? 'q' + si + '_' + ki : null, 's' + si, k.id]);
      });
      h += '</div></div>';
    });
    h += '</div><div class="orgpill" id="orgpill">SÓCIOS</div>';
    box.innerHTML = h; box._ids = ids;
    var lid = {}; D.forEach(function (p) { if (p.lider) lid[p.lider] = 1; });
    var areas = {}; D.forEach(function (p) { if (p.area) areas[p.area] = 1; });
    document.getElementById('orgtop').innerHTML = '<span class="dot"></span><span>Organograma · ' + D.length + ' pessoas · ' + Object.keys(lid).length + ' líderes · ' + Object.keys(areas).length + ' áreas</span>' +
      '<div class="orgzoom" role="group" aria-label="Zoom do organograma"><button data-act="oz-out" aria-label="Diminuir zoom">−</button><span id="ozpct">100%</span><button data-act="oz-in" aria-label="Aumentar zoom">+</button><button data-act="oz-fit" class="fit">Ajustar</button></div>';
    orgZoom(ORG.z);
    orgLines();
  }

  function orgSel(id) {
    var box = document.getElementById('orgstage'); if (!box || !ORG.data) return;
    ORG.sel = id || null;
    var q = function (sel) { return Array.prototype.slice.call(box.querySelectorAll(sel)); };
    q('.on').forEach(function (e) { e.classList.remove('on'); });
    q('.orgln').forEach(function (e) { e.classList.remove('hl'); });
    box.classList.toggle('orgsel', !!id);
    if (!id) return;
    var by = {}; ORG.data.forEach(function (p) { by[p.id] = p; });
    var byName = {}; ORG.data.forEach(function (p) { if (p.tipo !== 'membro') byName[p.nome] = p; });
    var p = by[id]; if (!p) return;
    var lead = p.tipo === 'membro' ? byName[p.lider] : (p.tipo === 'lider' ? p : null);
    var soc = p.tipo === 'socio' ? p : (lead ? byName[lead.lider] : null);
    var act = [p, lead, soc].filter(Boolean);
    act.forEach(function (x) { q('[data-pid="' + x.id + '"]').forEach(function (e) { e.classList.add('on'); }); });
    if (lead) { q('.orgsquad[data-lid="' + lead.id + '"]').forEach(function (e) { e.classList.add('on'); }); q('.orgln[data-lid="' + lead.id + '"]').forEach(function (e) { e.classList.add('hl'); }); }
    if (p.tipo === 'socio') q('.orgcard:not(.soc)').forEach(function (e) { var l = by[e.getAttribute('data-pid')]; if (l && l.lider === p.nome) { e.classList.add('on'); q('.orgln[data-lid="' + l.id + '"]').forEach(function (x) { x.classList.add('hl'); }); } });
    if (p.tipo === 'lider') q('.orgsquad[data-lid="' + p.id + '"] .m').forEach(function (e) { e.classList.add('on'); });
  }
  /* ---------- painel da pessoa (clique no organograma) ---------- */
  function odate(s) { var p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function omonths(a, b) { var m = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()); if (b.getDate() < a.getDate()) m--; return Math.max(0, m); }
  function odur(m) {
    if (m < 1) return 'menos de 1 mês';
    var y = Math.floor(m / 12), r = m % 12, t = [];
    if (y) t.push(y + (y === 1 ? ' ano' : ' anos'));
    if (r) t.push(r + (r === 1 ? ' mês' : ' meses'));
    return t.join(' e ');
  }
  function ofmt(d) { var p = String(d).split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
  function orgPanel(id, keep) {
    var old = document.getElementById('orgpanel');
    if (!id || !ORG.data) { if (old) old.remove(); ORG.pid = null; return; }
    var by = {}; ORG.data.forEach(function (p) { by[p.id] = p; });
    var p = by[id]; if (!p) { if (old) old.remove(); return; }
    if (ORG.pid !== id && !keep) ORG.tab = 'tr';
    ORG.pid = id;
    var now = new Date(), tr = (ORG.traj && ORG.traj[id]) || [], sup = tr.length > 1;
    var meses = p.admissao ? omonths(odate(p.admissao), now) : null;
    var kids = ORG.data.filter(function (x) { return x.lider === p.nome; });
    function nteam(n) { var c = ORG.data.filter(function (x) { return x.lider === n; }), t = c.length; c.forEach(function (x) { t += nteam(x.nome); }); return t; }
    var cls = 'a-' + orgAreaCls(p.area || '');
    var h = '<div class="ohd">' + orgAv(p, 'oav big') + '<div><h2>' + esc(p.nome) + '</h2>';
    if (sup) h += '<p>' + esc(tr[tr.length - 1].cargo) + '</p><small>' + esc((p.area || '').toUpperCase()) + (nteam(p.nome) ? ' · ' + nteam(p.nome) + ' NO TIME' : '') + '</small>';
    else if (p.tipo === 'socio') h += '<p>' + esc(p.cargo || '') + '</p><small>' + esc((p.area || '').toUpperCase()) + '</small>';
    else h += (p.tipo === 'membro' && p.lider ? '<p>Equipe de ' + esc(p.lider) + '</p>' : '') + '<small>' + esc((p.area || '').toUpperCase()) + '</small>';
    h += '</div></div>';
    if (!sup) {
      h += '<div class="og">' + '<div class="ok k1"><small>ÁREA</small><b>' + esc(p.area || '—') + '</b></div>' + (meses !== null ? '<div class="ok k2"><small>TEMPO DE CASA</small><b>' + odur(meses) + '</b></div>' : '') + '</div>';
    } else {
      var ev = tr.map(function (t) { return { t: t, d: odate(t.data) }; });
      var promo = ev.length - 1;
      var y = Math.floor(meses / 12), r = meses % 12;
      {
        h += '<div class="ochips"><span class="c1">' + (y ? y + 'A ' : '') + r + 'M DE CASA</span><span class="c2">' + promo + (promo === 1 ? ' PROMOÇÃO' : ' PROMOÇÕES') + '</span><span class="c3">SUPERVISÃO POR PROMOÇÃO INTERNA</span></div>' +
          '<div class="og"><div class="ok k1"><small>TEMPO DE CASA</small><b>' + meses + ' m</b></div><div class="ok k2"><small>PROMOÇÕES</small><b>' + promo + '</b></div></div>' +
          '<h4>HISTÓRIA NA EMPRESA</h4><div class="otl">';
        var lbl = { admissao: 'ADMISSÃO', subida: 'SUBIDA DE NÍVEL', troca: 'TROCA DE CARGO' }, kc = { admissao: 'a', subida: 's', troca: 't' };
        ev.forEach(function (e, i) {
          h += '<div class="oev"><span class="odt ' + kc[e.t.tipo] + '"></span><b>' + esc(e.t.cargo) + '</b>' + (i === ev.length - 1 ? '<i class="oatual">ATUAL</i>' : '') + '<div><span class="otag ' + kc[e.t.tipo] + '">' + lbl[e.t.tipo] + '</span></div><small>' + ofmt(e.t.data) + '</small></div>';
        });
        h += '</div>';
      }
    }
    var html = '<button class="opx" data-opx aria-label="Fechar">×</button>' + h;
    if (!old) { old = document.createElement('aside'); old.id = 'orgpanel'; old.className = 'opn'; old.setAttribute('role', 'dialog'); old.setAttribute('aria-label', 'Detalhes da pessoa'); document.body.appendChild(old); }
    old.className = 'opn ' + cls; old.innerHTML = html;
  }
  document.addEventListener('click', function (e) {
    var box = document.getElementById('orgstage'); if (!box || !box.contains(e.target) && !e.target.closest('.orgwrap')) return;
    var el = e.target.closest('[data-pid]');
    if (el && box.contains(el)) { var id = el.getAttribute('data-pid'); orgSel(ORG.sel === id ? null : id); } else orgSel(null);
    orgPanel(ORG.sel);
  });
  document.addEventListener('click', function (e) {
    var pn = e.target.closest && e.target.closest('#orgpanel'); if (!pn) return;
    if (e.target.closest('[data-opx]')) { orgSel(null); orgPanel(null); return; }
    var t = e.target.closest('[data-otab]'); if (t) { ORG.tab = t.getAttribute('data-otab'); orgPanel(ORG.sel, true); }
  });
  document.addEventListener('keydown', function (e) {
    if (!document.getElementById('orgstage')) return;
    if (e.key === 'Escape' && ORG.sel) { orgSel(null); orgPanel(null); }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-pid]')) { e.preventDefault(); e.target.click(); }
  });
  function orgZoom(z) {
    var box = document.getElementById('orgstage'), sz = document.getElementById('orgsizer'); if (!box || !sz) return;
    z = Math.max(0.3, Math.min(1.6, z)); ORG.z = z;
    box.style.transform = 'scale(' + z + ')';
    sz.style.width = (box.offsetWidth * z) + 'px'; sz.style.height = (box.offsetHeight * z) + 'px';
    var p = document.getElementById('ozpct'); if (p) p.textContent = Math.round(z * 100) + '%';
  }
  function orgFit() {
    var box = document.getElementById('orgstage'), w = document.getElementById('orgwrap'); if (!box || !w) return;
    orgZoom(Math.floor(Math.min(1, (w.clientWidth - 48) / box.offsetWidth) * 20) / 20);
    w.scrollLeft = 0; w.scrollTop = 0;
  }
  document.addEventListener('wheel', function (e) {
    var w = document.getElementById('orgwrap'); if (!w || !e.ctrlKey || !w.contains(e.target)) return;
    e.preventDefault(); orgZoom(ORG.z * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  }, { passive: false });
  function orgLines() {
    var box = document.getElementById('orgstage'), sv = document.getElementById('orgsv'); if (!box || !sv) return;
    var st = box.getBoundingClientRect(), k = (st.width / box.offsetWidth) || 1;
    function pt(id, side) { var el = document.getElementById(id); if (!el) return null; var r = el.getBoundingClientRect(); return [(r.left - st.left + r.width / 2) / k, ((side === 'b' ? r.bottom : r.top) - st.top) / k, r]; }
    sv.setAttribute('width', box.offsetWidth); sv.setAttribute('height', box.offsetHeight);
    var o = '<defs><linearGradient id="orgg" x1="0" x2="1"><stop offset="0" stop-color="#B8ABF0"/><stop offset="1" stop-color="#8FC4EC"/></linearGradient></defs>';
    (box._ids || []).forEach(function (t) {
      var a = pt(t[2], 'b'), b = pt(t[0], 't'); if (!a || !b) return;
      var m = (a[1] + b[1]) / 2, d = 'M' + a[0] + ' ' + a[1] + ' C ' + a[0] + ' ' + m + ', ' + b[0] + ' ' + m + ', ' + b[0] + ' ' + b[1];
      o += '<g class="orgln" data-lid="' + t[3] + '"><path class="base" d="' + d + '" pathLength="1000" fill="none" stroke="url(#orgg)" stroke-width="1.8"/><path class="flow" d="' + d + '" pathLength="1000" fill="none" style="animation-delay:-' + (Math.random() * 3).toFixed(2) + 's"/><circle cx="' + b[0] + '" cy="' + (b[1] - 4) + '" r="3.2" fill="#9D8CE8"/></g>';
      if (t[1]) {
        var c = pt(t[0], 'b'), e = pt(t[1], 't');
        if (c && e) { var d2 = 'M' + c[0] + ' ' + c[1] + ' L ' + e[0] + ' ' + e[1]; o += '<g class="orgln" data-lid="' + t[3] + '"><path class="base" d="' + d2 + '" pathLength="1000" stroke="#B8ABF0" stroke-width="1.8"/><path class="flow" d="' + d2 + '" pathLength="1000" fill="none" style="animation-delay:-' + (Math.random() * 3).toFixed(2) + 's"/><circle cx="' + e[0] + '" cy="' + (e[1] - 6) + '" r="3.2" fill="#9D8CE8"/></g>'; }
      }
    });
    var s0 = document.getElementById('s0'), s1 = document.getElementById('s1'), pill = document.getElementById('orgpill');
    if (s0 && s1) {
      var r0 = s0.getBoundingClientRect(), r1 = s1.getBoundingClientRect(), y = (r0.top - st.top + r0.height * 0.42) / k, x0 = (r0.right - st.left) / k, x1 = (r1.left - st.left) / k;
      o += '<line x1="' + x0 + '" y1="' + y + '" x2="' + x1 + '" y2="' + y + '" stroke="#CFC8EE" stroke-width="1.5" stroke-dasharray="5 5"/>';
      if (pill) { pill.style.left = ((x0 + x1) / 2) + 'px'; pill.style.top = y + 'px'; pill.style.display = 'block'; }
    } else if (pill) pill.style.display = 'none';
    sv.innerHTML = o;
    orgSel(ORG.sel);
  }

  /* ---------- rotina ---------- */
  var DSEM = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex'];
  var ROT_MANHA = [['Check-in', 'Treinamento · Bitrix'], ['Treinamentos e Bitrix', ''], ['Check-point', 'Treinamentos · Bitrix'], ['Treinamentos e Bitrix', ''], ['Check-out', 'Treinamentos · Bitrix']];
  var ROT_BITRIX = { l: 'Bitrix', t: 'movimentar no CRM os pedidos de ganho vindos da Onvox' };
  var ROT_TREIN = { l: 'Treinamento', t: 'conversa com a equipe sobre regras, processos, estratégias comerciais e aperfeiçoamento' };
  function rotConsultor(d) {
    var m = [];
    if (d === 0) m.push({ l: 'Check-in', t: 'alinhamento individual com o seu supervisor e combinação das suas entregas da semana' });
    m.push(ROT_BITRIX, ROT_TREIN);
    return [
      { h: '09:00', f: '09:40', t: ROT_MANHA[d][0], tp: m, s: ROT_MANHA[d][1], k: 'tr' },
      { h: '09:40', f: '09:50', t: 'Pausa', k: 'pa' },
      { h: '10:00', f: '12:00', t: 'Prospecção – Callix', tp: ['Atender os clientes da concorrência'], k: 'pr' },
      { h: '12:00', f: '15:40', t: 'Renovação – Onvox', tp: ['Executar as atividades disponíveis', 'Seguir a estratégia liberada no sistema'], k: 're' },
      { zer: true, h: '15:30', f: '16:00' },
      { h: '15:40', f: '15:50', t: 'Pausa', k: 'pa' },
      { h: '16:00', f: '17:00', t: 'Prospecção – Callix', tp: ['Atender os clientes da concorrência'], k: 'pr' },
      { h: '17:00', f: '18:00', t: 'Onvox', tp: ['Executar as atividades de Convergência Fixa ou Concorrência MEI'], s: 'Convergência Fixa ou Concorrência MEI', k: 'li' }
    ];
  }
  var ROT_GESTAO = [
    { h: '09:00', f: '09:50', t: 'Check-in e treinamento', tp: ['Alinhar os objetivos do dia', 'Apresentar os resultados', 'Reforçar as estratégias comerciais', 'Realizar treinamentos com a equipe'], k: 'tr' },
    { h: '10:00', f: '12:00', t: 'Prospecção', tp: ['Monitorar a Callix', 'Acompanhar as abordagens da equipe', 'Sentar ao lado dos consultores que ainda não venderam', 'Identificar dificuldades e corrigir abordagens'], k: 'pr', ini: { t: 'Callix – Prospecção', i: ['PACE', 'Zerou vendas no dia anterior', 'Menor TMA'] } },
    { h: '12:00', f: '16:00', t: 'Renovações', tp: [['Acompanhar a execução das cadências de renovação (3 dias):', ['1º dia: garantir os contatos', '2º dia: garantir as ligações', '3º dia: garantir o envio da proposta']], 'Conferir se as propostas foram enviadas aos clientes que não responderam nas cadências anteriores'], k: 're', ini: { t: 'Renovação', i: ['PACE de renovação', 'Zerou vendas de renovação', 'PACE de aparelhos'] } },
    { zer: true, h: '15:30', f: '16:00' },
    { h: '16:00', f: '17:00', t: 'Prospecção', tp: ['Retomar o monitoramento da Callix', 'Identificar oportunidades de venda', 'Dar atenção individual aos consultores que ainda não venderam'], k: 'pr' },
    { h: '17:00', f: '18:00', t: 'Ligações 1:1', tp: ['Acompanhar as ligações', 'Dar feedback quando necessário'], k: 'li' }
  ];
  function mins(hm) { var x = hm.split(':'); return +x[0] * 60 + +x[1]; }
  function rotBlocos(lista, agora) {
    return '<div class="tl">' + lista.map(function (b) {
      var on = agora !== null && agora >= mins(b.h) && agora < mins(b.f), tag = on ? '<span class="agora">Agora</span>' : '';
      if (b.zer) return '<div class="row2"><div class="hr"></div><div class="zer">' + ic('clock') + 'Todos os dias, 15:30 às 16:00 · Reunião dos zerados' + (on ? '<span class="agora2">Agora</span>' : '') + '</div></div>';
      if (b.k === 'pa') return '<div class="row2"><div class="hr" style="padding-top:9px">' + b.h + '</div><div class="blk k-pa pausa' + (on ? ' now' : '') + '">' + tag + '<b>Pausa</b></div></div>';
      return '<div class="row2"><div class="hr">' + b.h + '<small>' + b.f + '</small></div><div class="blk k-' + b.k + (on ? ' now' : '') + '">' + tag + '<b>' + esc(b.t) + '</b>' + (b.p ? '<p>' + esc(b.p) + '</p>' : '') + (b.tp ? '<ul class="tp">' + b.tp.map(function (x) { return '<li>' + (typeof x === 'string' ? esc(x) : !Array.isArray(x) ? '<b>' + esc(x.l) + ':</b> ' + esc(x.t) : esc(x[0]) + '<ul class="tp sub">' + x[1].map(function (y) { return '<li>' + esc(y) + '</li>'; }).join('') + '</ul>') + '</li>'; }).join('') + '</ul>' : '') + (b.ini ? '<div class="start"><div class="st">' + ic('check') + 'Por onde começar</div><div class="grp"><b>' + esc(b.ini.t) + '</b><div class="chips">' + b.ini.i.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') + '</div></div></div>' : '') + '</div></div>';
    }).join('') + '</div>';
  }
  function rotSemana(hoje, agora) {
    var base = rotConsultor(0).filter(function (b) { return !b.zer; });
    var h = '<div class="wk"><table><thead><tr><th>Horário</th>' + DSEM.map(function (d, di) { return '<th' + (di === hoje ? ' class="hj"' : '') + '>' + d + '</th>'; }).join('') + '</tr></thead><tbody>';
    base.forEach(function (b, i) {
      var ag = agora !== null && agora >= mins(b.h) && agora < mins(b.f);
      h += '<tr class="k-' + b.k + (ag ? ' ag' : '') + '"><th>' + b.h + '–' + b.f + '</th>';
      for (var d = 0; d < 5; d++) {
        var x = rotConsultor(d).filter(function (y) { return !y.zer; })[i];
        h += '<td' + (d === hoje ? ' class="hj"' : '') + '>' + esc(x.t) + (x.s && i !== 3 ? '<small>' + esc(x.s) + '</small>' : '') + '</td>';
      }
      h += '</tr>';
    });
    return h + '</tbody></table></div><p class="rnote">Todos os dias, 15:30 às 16:00 · Reunião dos zerados. Renovação – Onvox: executar as atividades disponíveis e a estratégia liberada no sistema.</p>';
  }
  function rotKey() {
    var n = new Date(), dw = n.getDay(), am = n.getHours() * 60 + n.getMinutes();
    if (dw < 1 || dw > 5) return 'x';
    var all = [].concat(rotConsultor(dw - 1), ROT_GESTAO), k = [];
    all.forEach(function (b, i) { if (am >= mins(b.h) && am < mins(b.f)) k.push(i); });
    return dw + ':' + k.join(',');
  }
  setInterval(function () {
    if (document.hidden || !S.user || location.hash.indexOf('#/rotina') !== 0) return;
    if (rotKey() !== S.rotKey) rerenderKeepScroll();
  }, 20000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && S.user && location.hash.indexOf('#/rotina') === 0 && rotKey() !== S.rotKey) rerenderKeepScroll(); });
  function vRotina(qual) {
    if (qual !== 'gestao' && qual !== 'forca') { go('#/rotina/forca'); return ''; }
    var now = new Date(), dow = now.getDay(), hoje = dow >= 1 && dow <= 5 ? dow - 1 : -1, agoraMin = now.getHours() * 60 + now.getMinutes();
    if (S.rotDia === undefined) S.rotDia = hoje >= 0 ? hoje : 0;
    S.rotKey = rotKey();
    var inner;
    if (qual === 'gestao') {
      inner = '<div class="crumb" style="margin-top:14px">Rotina › <b>Gestão</b></div><h1 class="big" style="font-size:clamp(28px,3.6vw,42px)">Gestão</h1><p class="sub">O dia do supervisor, hora a hora.</p>' + rotBlocos(ROT_GESTAO, hoje >= 0 ? agoraMin : null);
    } else {
      var modo = S.rotModo || 'dia';
      inner = '<div class="crumb" style="margin-top:14px">Rotina › <b>Força de vendas</b></div><h1 class="big" style="font-size:clamp(28px,3.6vw,42px)">Força de vendas</h1><p class="sub">O dia do consultor, hora a hora. Escolha o dia da semana.</p>' +
        '<div class="seg"><button class="' + (modo === 'dia' ? 'on' : '') + '" data-act="rot-modo" data-m="dia">Dia</button><button class="' + (modo === 'semana' ? 'on' : '') + '" data-act="rot-modo" data-m="semana">Semana inteira</button></div>';
      if (modo === 'dia') {
        inner += '<div class="days">' + DSEM.map(function (d, i) { return '<button class="' + (S.rotDia === i ? 'on' : '') + '" data-act="rot-dia" data-i="' + i + '">' + d + '<small>' + (i === hoje ? 'Hoje' : esc(ROT_MANHA[i][0].split(' ')[0] === 'Treinamentos' ? 'Treinamentos' : ROT_MANHA[i][0])) + '</small></button>'; }).join('') + '</div>' +
          rotBlocos(rotConsultor(S.rotDia), S.rotDia === hoje ? agoraMin : null);
      } else inner += rotSemana(hoje, hoje >= 0 ? agoraMin : null);
    }
    return layout(qual === 'gestao' ? 'rot:g' : 'rot:f', null, '<div class="view">' + topbar() + inner + '</div>');
  }

  function lkCard(l, i) {
    var d = ''; try { d = new URL(l.url).hostname.replace(/^www\./, ''); } catch (e) { d = l.url; }
    return '<a class="lk" href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer" data-n="' + esc((l.nome + ' ' + d).toLowerCase()) + '"><span class="lkav c' + (i % 4) + '">' + esc(l.nome.charAt(0).toUpperCase()) + '</span><span class="lkt"><b>' + esc(l.nome) + '</b><small>' + esc(d) + '</small></span><svg class="i ext" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a>';
  }
  var LK_CATS = [
    ['Consultas de empresa e número', 'Receita, Sintegra, JUCESP…'],
    ['Sistemas da Flex', 'Bitrix24, Ontime, Neosales…'],
    ['Vivo e treinamentos', 'Portal Info B2B, MVE, Trakin…'],
    ['Concorrência e comparação', 'Claro, Meu TIM, TudoCelular'],
    ['Ferramentas do dia a dia', 'ChatGPT, Google Maps, Correios…']
  ];
  var LK_FOLDER = '<svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor" aria-hidden="true"><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4h3.9c.6 0 1.2.3 1.6.8L12 6h6.5A2.5 2.5 0 0 1 21 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/></svg>';
  function vRepositorio() {
    var pastas = [], vpn = S.links.filter(function (l) { return l.grupo === 'vpn'; }), fora = S.links.filter(function (l) { return l.grupo === 'fora'; });
    if (vpn.length) pastas.push({ t: 'Rede Vivo (VPN)', d: vpn.map(function (l) { return l.nome; }).join(', '), arr: vpn, vpn: true });
    LK_CATS.forEach(function (c) {
      var arr = fora.filter(function (l) { return l.categoria === c[0]; });
      if (arr.length) pastas.push({ t: c[0], d: c[1], arr: arr });
    });
    var outros = fora.filter(function (l) { return !LK_CATS.some(function (c) { return c[0] === l.categoria; }); });
    if (outros.length) pastas.push({ t: 'Outros', d: outros.slice(0, 3).map(function (l) { return l.nome; }).join(', '), arr: outros });
    var fold = '<div class="fg" id="lkfold">' + pastas.map(function (p, i) {
      return '<button type="button" class="fd" data-lkp="' + i + '"><span class="fi' + (p.vpn ? ' v' : '') + '">' + LK_FOLDER + '</span><span class="ft"><b>' + esc(p.t) + '</b><small>' + esc(p.d) + '</small></span><span class="cnt">' + p.arr.length + '</span></button>';
    }).join('') + '</div>';
    var panels = pastas.map(function (p, i) {
      return '<div class="lpanel" id="lkp' + i + '" hidden><div class="bc"><button type="button" class="back" data-lkback>← Voltar</button><span>Links</span><span>/</span><b>' + esc(p.t) + '</b><span class="cnt">' + p.arr.length + '</span>' + (p.vpn ? '<span class="vpn">VPN</span>' : '') + '</div><div class="lgrid">' + p.arr.map(lkCard).join('') + '</div></div>';
    }).join('');
    var res = '<div class="lgrid" id="lkres" hidden>' + S.links.map(lkCard).join('') + '</div>';
    return layout('bib', null, '<div class="view">' + topbar() + '<h1 class="big" style="font-size:clamp(28px,3.6vw,42px)">Repositório</h1>' +
      '<div id="toppart"><div class="lsec"><div class="lsh"><b>Links</b></div><p class="sub" style="margin:4px 0 0">Links de sistemas e sites de consulta. Cada um abre numa nova aba.</p></div><label class="lsearch">' + ic('search') + '<input id="lksearch" type="search" placeholder="Buscar link…" autocomplete="off" aria-label="Buscar link"></label>' +
      '<div id="lkwrap">' + fold + panels + res + '<p class="empty" id="lknone" hidden>Nenhum link encontrado.</p></div></div>' +
      mtHtml('', 0) + '</div>');
  }
  function mtTree() {
    var ps = [], by = {};
    (S.mats || []).forEach(function (m) {
      var p = by[m.pasta]; if (!p) { p = by[m.pasta] = { nome: m.pasta, files: [], subs: [], sm: {} }; ps.push(p); }
      if (m.subpasta) { var sp = p.sm[m.subpasta]; if (!sp) { sp = p.sm[m.subpasta] = { nome: m.subpasta, files: [] }; p.subs.push(sp); } sp.files.push(m); }
      else p.files.push(m);
    });
    return ps;
  }
  var MT_TIPO = { pdf: 'PDF', xls: 'XLS', vid: 'VÍDEO', img: 'IMG', arq: 'ARQ' };
  function mtNome(n) {
    return String(n).replace(/\.(pdf|xlsx?|pptx?|docx?|mp4|mov|avi|png|jpe?g|gif|zip|csv|txt)$/i, '').replace(/_+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  }
  var MT_NOME = { pdf: 'PDF', xls: 'Planilha', vid: 'Vídeo', img: 'Imagem', arq: 'Arquivo' };
  function mtRow(m) {
    var t = MT_TIPO[m.tipo] ? m.tipo : 'arq', n = String(m.nome).replace(/\s+$/, '');
    return '<a class="lk" href="' + esc(m.url) + '" target="_blank" rel="noopener noreferrer" data-n="' + esc((n + ' ' + mtNome(n) + ' ' + m.pasta + ' ' + (m.subpasta || '')).toLowerCase()) + '"><span class="lkav tpv ' + t + '">' + MT_TIPO[t] + '</span><span class="lkt"><b title="' + esc(n) + '">' + esc(mtNome(n)) + '</b><small>' + MT_NOME[t] + '</small></span><svg class="i ext" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a>';
  }
  function mtLista(nomes) {
    var n = nomes.map(function (x) { return mtNome(x); });
    return n.slice(0, 3).join(', ') + (n.length > 3 ? '…' : '');
  }
  function mtSub(p) {
    var n = p.subs.map(function (s) { return s.nome; }).concat(p.files.map(function (f) { return mtNome(f.nome); }));
    return n.slice(0, 3).join(', ') + (n.length > 3 ? '…' : '');
  }
  function mtHtml(oldList, hasOld) {
    var ps = mtTree();
    var oldH = hasOld ? '<div class="lsec"><div class="lsh"><b>Materiais das situações</b></div>' + oldList + '</div>' : '';
    if (!ps.length) return '<div id="mthead"><div class="lsec"><div class="lsh"><b>Materiais</b></div>' + (hasOld ? '' : '<p class="empty">Nenhum material cadastrado ainda.</p>') + '</div>' + oldH + '</div>';
    var tot = function (p) { return p.files.length + p.subs.reduce(function (a, s) { return a + s.files.length; }, 0); };
    var grid = '<div class="fg" id="mtfold">' + ps.map(function (p, i) {
      return '<button type="button" class="fd" data-mp="p' + i + '"><span class="fi">' + LK_FOLDER + '</span><span class="ft"><b>' + esc(p.nome) + '</b><small>' + esc(mtSub(p)) + '</small></span><span class="cnt">' + tot(p) + '</span></button>';
    }).join('') + '</div>';
    var panels = ps.map(function (p, i) {
      var subs = p.subs.length ? '<div class="fg fgs">' + p.subs.map(function (sp, j) { return '<button type="button" class="fd" data-mp="p' + i + 's' + j + '"><span class="fi">' + LK_FOLDER + '</span><span class="ft"><b>' + esc(sp.nome) + '</b><small>' + esc(mtLista(sp.files.map(function (f) { return f.nome; }))) + '</small></span><span class="cnt">' + sp.files.length + '</span></button>'; }).join('') + '</div>' : '';
      var out = '<div class="mpanel" id="mp-p' + i + '" hidden><div class="bc"><button type="button" class="back" data-mp="">← Voltar</button><span>Materiais</span><span>/</span><b>' + esc(p.nome) + '</b><span class="cnt">' + tot(p) + '</span></div>' + subs + '<div class="lgrid">' + p.files.map(mtRow).join('') + '</div></div>';
      p.subs.forEach(function (sp, j) {
        out += '<div class="mpanel" id="mp-p' + i + 's' + j + '" hidden><div class="bc"><button type="button" class="back" data-mp="p' + i + '">← Voltar</button><span>Materiais</span><span>/</span><span>' + esc(p.nome) + '</span><span>/</span><b>' + esc(sp.nome) + '</b><span class="cnt">' + sp.files.length + '</span></div><div class="lgrid">' + sp.files.map(mtRow).join('') + '</div></div>';
      });
      return out;
    }).join('');
    return '<div id="mthead"><div class="lsec"><div class="lsh"><b>Materiais</b></div><p class="sub" style="margin:4px 0 0">Cada material abre direto no Drive, numa nova aba.</p>' +
      '<label class="lsearch" style="margin-top:14px">' + ic('search') + '<input id="mtsearch" type="search" placeholder="Buscar material…" autocomplete="off" aria-label="Buscar material"></label>' +
      '<div id="mtwrap">' + grid + panels + '<div class="lgrid" id="mtres" hidden>' + (S.mats || []).map(mtRow).join('') + '</div><p class="empty" id="mtnone" hidden>Nenhum material encontrado.</p></div></div>' + oldH + '</div>';
  }
  function mtShow(id) {
    var f = document.getElementById('mtfold'); if (!f) return;
    f.hidden = !!id;
    document.querySelectorAll('.mpanel').forEach(function (p) { p.hidden = p.id !== 'mp-' + id; });
  }
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('[data-mp]') : null; if (!t) return;
    mtShow(t.getAttribute('data-mp')); window.scrollTo(0, 0);
  });
  document.addEventListener('input', function (e) {
    if (!e.target || e.target.id !== 'mtsearch') return;
    var q = e.target.value.trim().toLowerCase(), n = 0, res = document.getElementById('mtres'), f = document.getElementById('mtfold');
    if (!res || !f) return;
    res.hidden = !q;
    if (!q) { document.getElementById('mtnone').hidden = true; mtShow(''); return; }
    f.hidden = true; document.querySelectorAll('.mpanel').forEach(function (p) { p.hidden = true; });
    res.querySelectorAll('.lk').forEach(function (a) { var ok = a.getAttribute('data-n').indexOf(q) > -1; a.hidden = !ok; if (ok) n++; });
    document.getElementById('mtnone').hidden = n > 0;
  });
  function lkShow(i) {
    var f = document.getElementById('lkfold'); if (!f) return;
    f.hidden = i != null;
    document.querySelectorAll('#lkwrap .lpanel').forEach(function (p) { p.hidden = String(p.id) !== 'lkp' + i; });
  }
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('[data-lkp],[data-lkback]') : null; if (!t) return;
    if (t.hasAttribute('data-lkback')) lkShow(null); else { lkShow(t.getAttribute('data-lkp')); window.scrollTo(0, 0); }
  });
  document.addEventListener('input', function (e) {
    if (!e.target || e.target.id !== 'lksearch') return;
    var q = e.target.value.trim().toLowerCase(), n = 0, res = document.getElementById('lkres'), f = document.getElementById('lkfold');
    if (!res || !f) return;
    if (!q) { res.hidden = true; lkShow(null); document.getElementById('lknone').hidden = true; return; }
    f.hidden = true; document.querySelectorAll('#lkwrap .lpanel').forEach(function (p) { p.hidden = true; });
    res.hidden = false;
    res.querySelectorAll('.lk').forEach(function (a) { var ok = a.getAttribute('data-n').indexOf(q) > -1; a.hidden = !ok; if (ok) n++; });
    document.getElementById('lknone').hidden = n > 0;
  });

  /* ---------- Book de objeções ---------- */
  function boPh(t) { return esc(t).replace(/\[[^\]]+\]/g, function (m) { return '<mark class="ph">' + m + '</mark>'; }); }
  function boAll() { var r = []; (window.BOOK_OBJ || []).forEach(function (c) { c.obs.forEach(function (o) { r.push({ c: c, o: o }); }); }); return r; }
  function boId(o) { return 'o' + (o.n < 10 ? '0' : '') + o.n; }
  function boCard(o, cor, open) {
    var body;
    if (o.resp) {
      body = '<div class="p3"><div class="p3a"><b>Atenção</b>' + boPh(o.aviso) + '</div><div class="c2"><b>Resposta</b>' + boPh(o.resp) + '</div></div>';
    } else {
      body = '<div class="p3"><div class="c1"><b>Concorde</b>' + boPh(o.c) + '</div><div class="c2"><b>Explique</b>' + boPh(o.e) + '</div><div class="c3"><b>Direcione</b>' + boPh(o.d) + '</div></div>';
    }
    if (o.dica) body += '<div class="tip">💡 ' + boPh(o.dica) + '</div>';
    return '<div class="ob' + (open ? ' open' : '') + '" id="' + boId(o) + '" style="--c:' + cor + '"><button type="button" class="obh" data-bo="' + boId(o) + '"><em>#' + (o.n < 10 ? '0' : '') + o.n + '</em><span>“' + esc(o.t) + '”</span><u>›</u></button><div class="obb">' + body + '</div></div>';
  }
  function vBookObj(sub) {
    var D = window.BOOK_OBJ || [], inner;
    var head = '<h1 class="big" style="font-size:clamp(28px,3.6vw,42px)">Book de objeções</h1>';
    var cat = null, open = null;
    if (sub && sub.charAt(0) === 'c') cat = D.filter(function (c) { return 'c' + c.n === sub; })[0];
    if (sub && sub.charAt(0) === 'o') { var hit = boAll().filter(function (r) { return boId(r.o) === sub; })[0]; if (hit) { cat = hit.c; open = sub; } }
    if (cat) {
      inner = '<div class="crumb" style="margin-top:14px"><a href="#/book-objecoes">Book de objeções</a> › <b>Categoria ' + cat.n + '</b></div>' +
        '<div class="boban" style="--c:' + cat.cor + '"><small>CATEGORIA ' + cat.n + '</small><h2>' + esc(cat.nome) + '</h2><p>' + esc(cat.intro) + '</p></div>' +
        '<div class="sec2">Escolha a objeção</div>' + cat.obs.map(function (o) { return boCard(o, cat.cor, boId(o) === open); }).join('');
    } else {
      var steps = [['Concorde', 'Valide o ponto de vista. Nunca confronte diretamente. Crie empatia.'], ['Explique', 'Traga o argumento que transforma a objeção em oportunidade.'], ['Direcione', 'Conduza com uma pergunta de avanço ou fechamento.']];
      inner = head + '<p class="sub">Respostas calibradas para PME / MEI · Foco B2B · Vivo Empresas</p>' +
        '<div class="how"><h3>Como usar este book</h3><p>Objeção não é “não”. É um pedido de segurança ou informação. Use a regra dos 3 passos em qualquer situação: Concorde → Explique → Direcione. Quanto mais natural soar a resposta, mais eficaz ela é.</p><div class="steps">' +
        steps.map(function (s, i) { return '<div class="st"><i>' + (i + 1) + '</i><b>' + s[0] + '</b><span>' + s[1] + '</span></div>'; }).join('') + '</div></div>' +
        '<div class="sec2">Categorias</div><div class="bocats">' + D.map(function (c) { return '<a class="bocat" href="#/book-objecoes/c' + c.n + '" style="--c:' + c.cor + '"><span class="n">' + c.n + '</span><span><b>' + esc(c.nome) + '</b><small>' + c.obs.length + (c.obs.length === 1 ? ' objeção' : ' objeções') + '</small></span></a>'; }).join('') + '</div>' +
        '<div class="sec2">Índice de objeções</div><input id="bosearch" class="bosrch" type="search" placeholder="Buscar objeção… (ex.: caro, sócio, WhatsApp)" autocomplete="off">' +
        '<div class="boidx" id="boidx">' + boAll().map(function (r) { var txt = [r.o.t, r.o.c, r.o.e, r.o.d, r.o.dica, r.o.resp].join(' ').toLowerCase(); return '<a href="#/book-objecoes/' + boId(r.o) + '" data-n="' + esc(txt) + '" style="--c:' + r.c.cor + '"><i>' + (r.o.n < 10 ? '0' : '') + r.o.n + '</i><span>' + esc(r.o.t) + '</span></a>'; }).join('') + '</div>' +
        '<p class="empty" id="bonone" hidden>Nenhuma objeção encontrada.</p>' +
        '<p class="boquote">“Objeção não é obstáculo. É o cliente pedindo permissão para comprar.”<small>Flex Soluções · Parceiro Oficial Vivo Empresas · #JeitoFlexDeSer · 2026</small></p>';
    }
    return layout('book', null, '<div class="view">' + topbar() + inner + '</div>');
  }
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-bo]') : null; if (!b) return;
    var box = b.parentNode; box.classList.toggle('open');
  });
  document.addEventListener('input', function (e) {
    if (!e.target || e.target.id !== 'bosearch') return;
    var q = e.target.value.trim().toLowerCase(), n = 0;
    document.querySelectorAll('#boidx a').forEach(function (a) { var ok = !q || a.getAttribute('data-n').indexOf(q) > -1; a.hidden = !ok; if (ok) n++; });
    document.getElementById('bonone').hidden = n > 0;
  });
  /* ---------- Gerador de proposta ---------- */
  var GP = { ready: null, eng: null, cat: null, cities: null, props: [] };
  function gpNorm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  async function gpLoad() {
    if (GP.ready) return GP.ready;
    GP.ready = (async function () {
      var kr = await sb.from('org_config').select('valor').eq('chave', 'catalogo_chave').maybeSingle();
      var hex = kr.data && kr.data.valor;
      if (!hex) throw new Error('Não foi possível abrir o catálogo agora. Tente de novo em instantes.');
      var resp = await fetch('proposta-catalogo.bin?v=1'); if (!resp.ok) throw new Error('Catálogo indisponível.');
      var buf = new Uint8Array(await resp.arrayBuffer());
      var key = await crypto.subtle.importKey('raw', new Uint8Array(hex.match(/../g).map(function (h) { return parseInt(h, 16); })), 'AES-GCM', false, ['decrypt']);
      var gz = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, key, buf.slice(12));
      var txt = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      GP.cat = JSON.parse(txt);
      GP.eng = await import('./proposta/engine.mjs?v=1');
      var cr = await fetch('proposta/cidades.json?v=1'); GP.cities = (await cr.json()).map(function (c) { return { n: c[0], u: c[1], k: gpNorm(c[0]) }; });
    })();
    GP.ready.catch(function () { GP.ready = null; });
    return GP.ready;
  }
  var GP_UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
  var GP_MODOS = [['mobile', 'Móvel avulso'], ['combo', 'Móvel + internet'], ['combo_fixed', 'Móvel + internet + fixo'], ['fiber', 'Internet avulsa'], ['fiber_fixed', 'Internet + fixo'], ['tv', 'Internet + TV'], ['tv_fixed', 'Internet + TV + fixo'], ['complete', 'Móvel + internet + TV'], ['complete_fixed', 'Móvel + internet + TV + fixo']];
  function vProposta() {
    function fld(label, inner, cls, id) { return '<label class="gpf ' + (cls || '') + '"' + (id ? ' id="' + id + '"' : '') + '>' + label + inner + '</label>'; }
    function inp(name, extra) { return '<input name="' + name + '" ' + (extra || '') + '>'; }
    function chk(name, label, id) { return '<label class="gpc full" id="' + id + '"><input type="checkbox" name="' + name + '"> ' + label + '</label>'; }
    var form = '<form id="gp" class="gpn" novalidate autocomplete="off"><h2>Dados do cliente</h2><div class="gpg">' +
      fld('Perfil', '<select name="segment"><option>CNPJ</option><option>CPF</option></select>') +
      fld('Situação', '<select name="situacao"><option value="atual">Já possui serviços</option><option value="nova">Nova contratação</option></select>') +
      '<div class="full gpcity"><label class="gpf">Cidade' + inp('city', 'maxlength="100" placeholder="Digite a cidade…"') + '</label><label class="gpf">UF<select name="uf"><option value="">—</option>' + GP_UFS.map(function (u) { return '<option>' + u + '</option>'; }).join('') + '</select></label><div class="gpsug" id="gpsug" hidden></div></div>' +
      fld('Serviços na proposta', '<select name="modo">' + GP_MODOS.map(function (m) { return '<option value="' + m[0] + '">' + m[1] + '</option>'; }).join('') + '</select>', 'full') +
      fld('Linhas móveis', inp('lines', 'type="number" min="1" max="20" value="1"'), '', 'gp-lines') +
      fld('<span id="gp-blabel">Valor que paga hoje (R$)</span>', inp('budget', 'inputmode="decimal" maxlength="20" placeholder="Ex.: 250,00"'), '', 'gp-budget') +
      fld('GB atuais no total', inp('currentGB', 'type="number" min="0" max="20000" placeholder="Opcional"'), '', 'gp-cgb') +
      fld('GB mínimos desejados', inp('targetGB', 'type="number" min="0" max="20000" placeholder="Opcional"'), '', 'gp-dgb') +
      fld('Internet atual (Mega)', inp('currentSpeedMbps', 'type="number" min="0" max="10000" placeholder="Opcional"'), '', 'gp-cfib') +
      fld('Internet desejada (Mega)', inp('speedMbps', 'type="number" min="0" max="10000" placeholder="Opcional"'), '', 'gp-dfib') +
      fld('Pacote de TV', '<select name="tv"><option value="Essencial">Essencial</option><option value="Avançado">Avançado</option><option value="Completo">Completo</option></select>', 'full', 'gp-tv') +
      chk('currentVoice', 'Já possui telefone fixo', 'gp-cvoice') +
      '<p class="gph full" id="gp-help">Em branco, o mínimo será a franquia atual informada.</p></div>' +
      '<details class="gpmore"><summary>Condições da proposta <span>(portabilidade, débito, convergência, anual…)</span></summary><div class="gpg">' +
      fld('Linhas em portabilidade', inp('portLines', 'type="number" min="0" max="1" value="0"'), 'full', 'gp-port') +
      chk('debit', 'Débito automático elegível', 'gp-debit') + chk('convergence', 'Convergência elegível', 'gp-conv') + chk('allowAnnual', 'Incluir ofertas com cobrança anual', 'gp-annual') +
      fld('Referência do cliente', inp('reference', 'maxlength="120" placeholder="Opcional"')) + fld('Assinatura', inp('consultant', 'maxlength="120" placeholder="Opcional"')) +
      '</div></details><button class="gpbtn" type="submit" id="gp-go" disabled>Carregando catálogo…</button></form>';
    var res = '<div class="gpn"><h2>Propostas</h2><p class="gpnote" id="gp-note">Preencha os dados do cliente e clique em <b>Gerar propostas</b>. Até 3 opções aparecem aqui, com a comparação e o texto pronto para copiar.</p>' +
      '<div class="gpopts" id="gp-opts" hidden></div>' +
      '<div id="gp-sel" hidden><h3>Hoje × proposta escolhida</h3><div class="gpscroll"><table class="gpt"><thead><tr><th>Serviço</th><th>Hoje</th><th>Proposta</th></tr></thead><tbody id="gp-cmp"></tbody></table></div>' +
      '<p class="gpsave" id="gp-save" hidden></p><ul class="gpal" id="gp-chg" hidden></ul>' +
      '<details class="gpdet"><summary>Composição, condições e fontes</summary><ul id="gp-comp"></ul><p class="gph" id="gp-src"></p></details>' +
      '<label class="gpc"><input type="checkbox" id="gp-ok"> Conferi vigência, cobertura e elegibilidade</label>' +
      '<label class="gph" for="gp-txt" style="margin-top:12px;display:block">Texto para o cliente</label><textarea id="gp-txt" class="gptx" readonly rows="14"></textarea>' +
      '<button type="button" class="gpbtn" id="gp-copy" disabled>Copiar proposta</button><p class="gph" id="gp-cst" role="status"></p></div></div>';
    return layout('prop', null, '<div class="view">' + topbar() + '<h1 class="big" style="font-size:clamp(28px,3.6vw,42px)">Gerador de proposta</h1><p class="sub">Informe o que o cliente tem hoje e compare as ofertas Vivo Empresas na hora da ligação.</p><div class="gpgrid">' + form + res + '</div></div>');
  }
  function gpBind() {
    var f = document.getElementById('gp'); if (!f) return;
    var $ = function (id) { return document.getElementById(id); };
    var el = function (n) { return f.elements.namedItem(n); };
    var money = function (c) { return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(c / 100); };
    function svc() { var m = el('modo').value; return { mobile: /^(mobile|combo|complete)/.test(m), fiber: m !== 'mobile', voice: /_fixed$/.test(m), tv: /^(tv|complete)/.test(m) }; }
    function show(id, on) { var c = $(id); c.hidden = !on; c.querySelectorAll('input,select').forEach(function (i) { i.disabled = !on; }); }
    function fields() {
      var s = svc(), nova = el('situacao').value === 'nova', cnpj = el('segment').value === 'CNPJ';
      show('gp-lines', s.mobile); show('gp-cgb', s.mobile && !nova); show('gp-dgb', s.mobile); show('gp-cfib', s.fiber && !nova); show('gp-dfib', s.fiber);
      show('gp-cvoice', s.fiber && !nova); show('gp-tv', s.tv); show('gp-port', s.mobile && cnpj); show('gp-debit', s.mobile && cnpj); show('gp-conv', s.mobile && s.fiber && cnpj);
      $('gp-help').hidden = !s.mobile || nova;
      $('gp-blabel').textContent = nova ? 'Orçamento mensal (R$)' : 'Valor que paga hoje (R$)';
      el('portLines').max = el('lines').value || '1';
    }
    function note(t, err, html) { var n = $('gp-note'); if (html) n.innerHTML = t; else n.textContent = t; n.classList.toggle('err', !!err); n.hidden = false; }
    function clear() { GP.props = []; $('gp-opts').innerHTML = ''; $('gp-opts').hidden = true; $('gp-sel').hidden = true; $('gp-ok').checked = false; $('gp-copy').disabled = true; $('gp-cst').textContent = ''; }
    function cityOf() {
      var c = el('city').value.trim(), u = el('uf').value; if (!c) return { ok: true, city: '', uf: u };
      if (!GP.cities) return { ok: false, msg: 'O catálogo ainda está carregando.' };
      var k = gpNorm(c.replace(/\s*[\/–-]\s*[A-Za-z]{2}\s*$/, '')), m = c.match(/[\/–-]\s*([A-Za-z]{2})\s*$/), uu = u || (m ? m[1].toUpperCase() : '');
      var f = GP.cities.filter(function (x) { return x.k === k && (!uu || x.u === uu); });
      if (f.length === 1) return { ok: true, city: f[0].n, uf: f[0].u };
      if (f.length > 1) return { ok: false, msg: 'Há mais de uma cidade com esse nome. Escolha a UF.' };
      return { ok: false, msg: 'Cidade não encontrada. Escolha uma cidade da lista.' };
    }
    function optNum(n) { return el(n).disabled || el(n).value === '' ? null : Number(el(n).value); }
    function payload(ct) {
      var s = svc(), cnpj = el('segment').value === 'CNPJ';
      return { segment: el('segment').value, newCustomer: el('situacao').value === 'nova', city: ct.city, uf: ct.uf, lines: s.mobile ? Number(el('lines').value) : 0, withFiber: s.fiber, voice: s.voice, tv: s.tv ? el('tv').value : '', budget: el('budget').value.trim(),
        currentGB: optNum('currentGB'), targetGB: optNum('targetGB'), currentSpeedMbps: optNum('currentSpeedMbps'), speedMbps: optNum('speedMbps'),
        currentVoice: !el('currentVoice').disabled && el('currentVoice').checked, portLines: s.mobile && cnpj ? optNum('portLines') || 0 : 0, debit: s.mobile && cnpj && el('debit').checked,
        convergence: s.mobile && s.fiber && cnpj && el('convergence').checked, allowAnnual: el('allowAnnual').checked, reference: el('reference').value.trim(), consultant: el('consultant').value.trim() };
    }
    function li(items) { return items.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join(''); }
    function pick(i) {
      var p = GP.props[i];
      $('gp-opts').querySelectorAll('button').forEach(function (b, j) { b.setAttribute('aria-pressed', String(j === i)); });
      $('gp-cmp').innerHTML = p.comparacao.map(function (r) { return '<tr><th scope="row">' + esc(r[0]) + '</th><td>' + esc(r[1]) + '</td><td><b>' + esc(r[2]) + '</b></td></tr>'; }).join('');
      var sv = p.monthlySavingCents; $('gp-save').hidden = sv == null || sv === undefined; $('gp-save').textContent = sv > 0 ? 'Economia de ' + money(sv) + '/mês' : sv === 0 ? 'Mantém o valor mensal' : '';
      if (!(sv > 0) && sv !== 0) $('gp-save').hidden = true;
      $('gp-chg').innerHTML = li(p.alteracoes); $('gp-chg').hidden = !p.alteracoes.length;
      var cond = Array.from(new Set(p.rules)); if (p.setupCents) cond.push('Instalação ou adesão de ' + money(p.setupCents)); if (p.annualCents) cond.push('Cobrança anual de ' + money(p.annualCents));
      $('gp-comp').innerHTML = li(p.components.map(function (c) { return c.name + ' · ' + money(c.cents); }).concat(cond));
      $('gp-src').textContent = p.sources.map(function (s) { return s.book + ' · p. ' + s.page; }).join('  |  ');
      $('gp-txt').value = p.textoWhatsApp; $('gp-cst').textContent = ''; $('gp-sel').hidden = false;
    }
    function render(r) {
      GP.props = r.propostas;
      if (!GP.props.length) { note(r.mensagem || 'Nenhuma proposta compatível.'); return; }
      note(GP.props.length === 1 ? '1 opção disponível' : GP.props.length + ' opções disponíveis');
      $('gp-opts').innerHTML = GP.props.map(function (p, i) {
        var d = []; if (p.lines) d.push(p.lines + ' linha(s) · ' + p.totalGB + 'GB no total'); if (p.speedMbps) d.push(p.speedMbps + ' Mega'); if (p.voice) d.push('Fixo'); if (p.tv) d.push('TV ' + p.tv);
        var sv = p.monthlySavingCents > 0 ? '<small>economiza ' + money(p.monthlySavingCents) + '/mês</small>' : '';
        return '<button type="button" class="gpop" data-i="' + i + '" aria-pressed="false"><span><span class="gpt1">' + esc(p.titulo) + '</span><b>' + esc(p.name) + '</b><small>' + esc(d.join(' · ')) + '</small></span><span class="gppr"><strong>' + money(p.monthlyCents) + '</strong>' + sv + '</span></button>';
      }).join('');
      $('gp-opts').hidden = false; $('gp-opts').querySelectorAll('button').forEach(function (b) { b.addEventListener('click', function () { pick(Number(b.getAttribute('data-i'))); }); });
      pick(0);
    }
    f.addEventListener('input', function (e) { clear(); fields(); note('Gere as propostas com os dados informados.'); if (e.target && e.target.name === 'city') sug(); });
    f.addEventListener('change', function (e) { fields(); if (e.target && e.target.name === 'uf') sug(); });
    function sug() {
      var box = $('gpsug'), q = gpNorm(el('city').value), u = el('uf').value;
      if (!GP.cities || q.length < 2) { box.hidden = true; return; }
      var toks = q.split(' '), r = GP.cities.filter(function (c) { return (!u || c.u === u) && toks.every(function (t) { return c.k.indexOf(t) > -1; }); }).sort(function (a, b) { return (a.k.indexOf(q) === 0 ? 0 : 1) - (b.k.indexOf(q) === 0 ? 0 : 1) || a.n.localeCompare(b.n, 'pt-BR'); }).slice(0, 8);
      if (!r.length || (r.length === 1 && gpNorm(r[0].n) === q && (!u || r[0].u === u) && el('city').value === r[0].n)) { box.hidden = true; return; }
      box.innerHTML = r.map(function (c) { return '<button type="button" data-n="' + esc(c.n) + '" data-u="' + c.u + '">' + esc(c.n) + ' <span>' + c.u + '</span></button>'; }).join(''); box.hidden = false;
    }
    $('gpsug').addEventListener('mousedown', function (e) { var b = e.target.closest('button'); if (!b) return; e.preventDefault(); el('city').value = b.getAttribute('data-n'); el('uf').value = b.getAttribute('data-u'); $('gpsug').hidden = true; clear(); });
    el('city').addEventListener('blur', function () { setTimeout(function () { $('gpsug').hidden = true; }, 150); });
    f.addEventListener('submit', function (e) {
      e.preventDefault(); clear();
      if (!GP.eng) { note('O catálogo ainda está carregando.', true); return; }
      var s = svc(), nova = el('situacao').value === 'nova', ct = cityOf();
      if (!ct.ok) { note(ct.msg, true); return; }
      if (nova && (!ct.city || !ct.uf)) { note('Informe a cidade e a UF da nova contratação.', true); return; }
      if (!nova && !el('budget').value.trim()) { note('Informe o valor que o cliente paga hoje.', true); return; }
      try { render(GP.eng.gerarPropostas(payload(ct), GP.cat.offers, { bonusPolicy: GP.cat.bonusPolicy })); } catch (err) { note(err.message || 'Não foi possível gerar as propostas.', true); }
    });
    $('gp-ok').addEventListener('change', function () { $('gp-copy').disabled = !$('gp-ok').checked; });
    $('gp-copy').addEventListener('click', async function () {
      try { await navigator.clipboard.writeText($('gp-txt').value); $('gp-cst').textContent = 'Proposta copiada.'; } catch (e) { $('gp-txt').focus(); $('gp-txt').select(); $('gp-cst').textContent = 'Texto selecionado. Copie pelo teclado ou pelo menu do celular.'; }
    });
    fields();
    var go = $('gp-go');
    gpLoad().then(function () { go.disabled = false; go.textContent = 'Gerar propostas'; }, function (e) { go.textContent = 'Catálogo indisponível'; note(e.message || 'Não foi possível carregar o catálogo.', true); });
  }
  function vConta() {
    var inner = '<div class="view">' + topbar('') + '<h1 class="big" style="font-size:clamp(28px,3.6vw,42px)">Minha conta</h1>' +
      '<div class="box" style="margin-top:20px;max-width:560px"><span class="lbl">Seus dados</span><p style="margin-top:8px;font-size:17px"><b>' + esc(S.user.nome) + '</b><br><span class="sub" style="font-size:15px">' + esc(S.user.email) + ' · ' + papelLabel('Editor') + '</span></p></div>' +
      '<form id="pf" class="box" style="margin-top:18px;max-width:560px" novalidate><span class="lbl">Trocar a senha</span>' +
      '<div class="field" style="margin-top:12px"><label for="np">Nova senha (mínimo 8 caracteres)</label><input class="inp" id="np" type="password" autocomplete="new-password"></div>' +
      '<div class="field" style="margin-top:12px"><label for="np2">Repita a nova senha</label><input class="inp" id="np2" type="password" autocomplete="new-password"></div>' +
      '<div id="pmsg"></div><button class="btn" type="submit" style="margin-top:16px">Salvar nova senha</button>' +
      '<p class="sub" style="font-size:14px;margin-top:12px">Esqueceu a senha? Peça ao seu gestor para definir uma nova.</p></form></div>';
    return layout('conta', null, inner);
  }

  /* ---------- edição (editor) ---------- */
  function blankSit() { return { id: '', titulo: '', categoria: (S.categorias[0] || {}).id || '', estrategia: '', etapa: (S.etapas[0] || {}).n || 1, icone: 'chat', pergunta: '', caminhos: [{ nome: 'Caminho 1', cliente: '', faca: '', fala: '' }], evite: '', materiais: [] }; }
  function previewHtml(d) {
    return '<div class="pv"><div class="t"><span class="ico">' + ic(d.icone) + '</span>' + esc(d.titulo || 'Sem título') + '</div>' +
      '<div class="r">“' + esc(d.pergunta || 'Pergunta inicial…') + '”</div>' +
      d.caminhos.map(function (c, i) { return '<div class="m"><i class="c' + (i % 4) + '"></i>' + esc(c.nome || 'Caminho') + '</div>'; }).join('') +
      (d.evite ? '<div class="e"><b>Evite:</b> ' + esc(d.evite) + '</div>' : '') + '</div>';
  }
  function opts(list, cur, v, t) { return list.map(function (x) { return '<option value="' + esc(v(x)) + '" ' + (String(v(x)) === String(cur) ? 'selected' : '') + '>' + esc(t(x)) + '</option>'; }).join(''); }
  function vEditar(id) {
    if (!isEditor()) return layout('', null, '<div class="view">' + topbar() + '<h1 class="big">Só editores editam</h1><p class="sub">Peça acesso de editor para alterar o conteúdo.</p><a class="btn" href="#/">Voltar</a></div>');
    var isNew = id === 'novo';
    if (!isNew && !sit(id)) return vSituacao(id);
    if (!S.draft || S.draft._for !== id) {
      var base = isNew ? blankSit() : clone(sit(id));
      base.caminhos = base.caminhos || []; base.materiais = base.materiais || [];
      base._for = id; S.draft = base;
    }
    var d = S.draft;
    var br = d.caminhos.map(function (c, i) {
      return '<div class="br c' + (i % 4) + '"><div class="brh"><input data-k="caminhos.' + i + '.nome" value="' + esc(c.nome) + '" aria-label="Nome do caminho">' +
        '<button class="ib" data-act="mv" data-i="' + i + '" data-d="-1" title="Subir" aria-label="Subir">' + ic('up') + '</button>' +
        '<button class="ib" data-act="mv" data-i="' + i + '" data-d="1" title="Descer" aria-label="Descer">' + ic('down') + '</button>' +
        '<button class="ib" data-act="rmpath" data-i="' + i + '" title="Remover" aria-label="Remover caminho">' + ic('trash') + '</button></div>' +
        '<div class="field"><label>O cliente diz</label><input class="inp" data-k="caminhos.' + i + '.cliente" value="' + esc(c.cliente) + '"></div>' +
        '<div class="field"><label>Faça</label><textarea class="inp" rows="2" data-k="caminhos.' + i + '.faca">' + esc(c.faca) + '</textarea></div>' +
        '<div class="field"><label>Fala sugerida (o vendedor pode copiar)</label><textarea class="inp" rows="2" data-k="caminhos.' + i + '.fala">' + esc(c.fala) + '</textarea></div></div>';
    }).join('');
    var mats = d.materiais.map(function (m, i) {
      return '<div class="matrow"><select class="inp" data-k="materiais.' + i + '.tipo">' + opts(['Case', 'Modelo', 'Tabela', 'Regra', 'Vídeo'], m.tipo, function (x) { return x; }, function (x) { return x; }) + '</select><input class="inp" data-k="materiais.' + i + '.titulo" value="' + esc(m.titulo) + '" placeholder="Nome do material"><button class="ib" data-act="rmmat" data-i="' + i + '" aria-label="Remover material">' + ic('trash') + '</button></div>';
    }).join('');
    var inner = '<div class="view"><div class="top"><button class="menubtn" data-act="open-menu" aria-label="Abrir menu">' + ic('menu') + '</button><div class="crumb" style="margin:0">' + (isNew ? 'Nova situação' : '<a href="#/situacao/' + esc(id) + '">' + esc(sit(id).titulo) + '</a> › <b>Editar</b>') + '</div><span></span></div>' +
      '<div class="sithead" style="margin-top:16px"><h1>' + (isNew ? 'Nova situação' : 'Editar situação') + '</h1><span class="status"><i></i>Rascunho</span>' +
      '<div class="acts"><button class="btn ghost" data-act="cancel">Cancelar</button><button class="btn" data-act="publish">Publicar</button></div></div>' +
      '<div class="edgrid"><div class="form">' +
      '<div class="field"><label>Título da situação</label><input class="inp" data-k="titulo" value="' + esc(d.titulo) + '" placeholder="Ex.: Está caro"></div>' +
      '<div class="field"><label>Estratégia</label><select class="inp" data-k="estrategia"><option value="">— Sem estratégia —</option>' + opts(S.estrategias, d.estrategia || '', function (e) { return e.id; }, function (e) { return e.nome; }) + '</select></div>' +
      '<div class="two"><div class="field"><label>Categoria</label><select class="inp" data-k="categoria">' + opts(S.categorias, d.categoria, function (c) { return c.id; }, function (c) { return c.nome; }) + '</select></div>' +
      '<div class="field"><label>Etapa do funil</label><select class="inp" data-k="etapa">' + opts(S.etapas, d.etapa, function (e) { return e.n; }, function (e) { return e.n + ' · ' + e.nome; }) + '</select></div></div>' +
      '<div class="field"><label>Ícone</label><select class="inp" data-k="icone">' + opts(ICONS, d.icone, function (x) { return x; }, function (x) { return ICON_NAMES[x] || x; }) + '</select></div>' +
      '<div class="field"><label>Pergunte primeiro</label><textarea class="inp" rows="2" data-k="pergunta" placeholder="A primeira pergunta que o vendedor deve fazer">' + esc(d.pergunta) + '</textarea></div>' +
      '<div class="sect"><h3>Caminhos da resposta</h3><span class="lbl" style="text-transform:none;letter-spacing:0;font-weight:500">Use as setas para reordenar</span></div>' + br +
      '<button class="add" data-act="addpath">' + ic('plus') + 'Adicionar caminho</button>' +
      '<div class="field"><label>Evite</label><textarea class="inp" rows="2" data-k="evite">' + esc(d.evite) + '</textarea></div>' +
      '<div class="field"><label>Provas e materiais</label>' + mats + '<button class="add" data-act="addmat">' + ic('plus') + 'Adicionar material</button></div>' +
      '</div><div class="edside side"><div class="box"><span class="lbl">Como o vendedor vê</span><div id="pv">' + previewHtml(d) + '</div></div>' +
      '<div class="note">Ao publicar, todos os vendedores veem o texto novo na próxima vez que abrirem ou atualizarem a página. A versão anterior fica guardada no histórico.</div>' +
      (isNew ? '' : '<button class="btn ghost" data-act="del">' + ic('trash') + 'Excluir situação</button>') + '</div></div></div>';
    return layout(isNew ? 'novo' : (est(d.estrategia) ? 'est:' + d.estrategia + ':' + d.categoria : 'cat:' + d.categoria), null, inner);
  }

  /* ---------- login e estados ---------- */
  function vLoading() { return '<div class="center"><div class="logo">F</div><p>Carregando o playbook…</p></div>'; }
  function vLoadError() { return '<div class="center"><div class="logo">F</div><h2>Não foi possível abrir o playbook</h2><p>' + esc(S.loadError) + '</p><div style="display:flex;gap:10px;margin-top:16px"><button class="btn" data-act="retry">Tentar de novo</button><button class="btn ghost" data-act="logout">Sair</button></div></div>'; }
  function vLogin() {
    return '<div class="login view"><div class="left"><div class="brand brandB"><img class="brandlogo" src="logo-flex.png" alt="Flex Soluções"></div>' +
      '<div class="hero"><h1>Tudo da Flex, num só lugar.</h1><ul>' +
      ['Playbook, rotina e calendário da equipe', 'Organograma e repositório de links', 'Funciona no computador e no celular'].map(function (t) { return '<li><span>' + ic('check') + '</span>' + t + '</li>'; }).join('') + '</ul></div></div>' +
      '<div class="right"><div class="card"><div class="lockic">' + ic('lock') + '</div><h2>Entrar no portal</h2>' +
      '<p class="s">Use o e-mail da Flex e a senha que o seu gestor passou para você.</p>' +
      '<form id="lf" novalidate><div class="field"><label for="em">E-mail</label><input class="inp" id="em" type="email" inputmode="email" autocomplete="username" placeholder="nome@seudominio.com.br" value="' + esc(S.loginEmail) + '"></div>' +
      '<div class="field" style="margin-top:14px"><label for="pw">Senha</label><input class="inp" id="pw" type="password" autocomplete="current-password"></div>' +
      '<div id="lmsg">' + (S.loginMsg ? '<div class="err" role="alert">' + esc(S.loginMsg) + '</div>' : '') + '</div>' +
      '<button class="btn go" type="submit" id="lbtn">Entrar</button></form>' +
      '<p class="fine">Esqueceu a senha? Peça ao seu gestor para definir uma nova.</p></div></div></div>';
  }

  /* ---------- roteador ---------- */
  function render() {
    var app = document.getElementById('app');
    document.body.classList.remove('menu'); HV.lock = true;
    var opn = document.getElementById('orgpanel'); if (opn) opn.remove(); ORG.pid = null; ORG.sel = null;
    if (!S.booted) { app.innerHTML = vLoading(); return; }
    var h = location.hash.replace(/^#/, '') || '/';
    var p = h.split('/').filter(Boolean);
    if (p[0] !== 'rotina') S.rotDia = undefined;
    if (!S.user) {
      if (S.loadError) { app.innerHTML = vLoadError(); return; }
      if (p[0] !== 'login') { location.hash = '#/login'; return; }
      app.innerHTML = vLogin(); return;
    }
    if (S.loadError) { app.innerHTML = vLoadError(); return; }
    if (p[0] === 'login') { S.first = false; location.hash = '#/calendario'; return; }
    if (!p.length && S.first !== false) { S.first = false; location.hash = '#/calendario'; return; }
    S.first = false;
    var html;
    if (!p.length) html = vHome();
    else if (p[0] === 'situacao') html = vSituacao(p[1]);
    else if (p[0] === 'categoria') html = vCategoria(p[1]);
    else if (p[0] === 'estrategia') html = vEstrategia(p[1], p[2]);
    else if (p[0] === 'ideias' || p[0] === 'etapas' || p[0] === 'etapa') html = isEditor() ? (p[0] === 'ideias' ? vIdeias(p[1]) : p[0] === 'etapas' ? vEtapas() : vEtapa(p[1])) : vHome();
    else if (p[0] === 'repositorio' || p[0] === 'biblioteca') html = vRepositorio();
    else if (p[0] === 'rotina') html = vRotina(p[1]);
    else if (p[0] === 'calendario') html = vCalendario();
    else if (p[0] === 'organograma') html = vOrganograma();
    else if (p[0] === 'book-objecoes') html = vBookObj(p[1]);
    else if (p[0] === 'proposta') html = vProposta();
    else if (p[0] === 'conta') html = vConta();
    else if (p[0] === 'editar') html = vEditar(p[1]);
    else html = vHome();
    if (p[0] !== 'editar') S.draft = null;
    app.innerHTML = html;
    window.scrollTo(0, 0);
    if (p[0] === 'book-objecoes' && p[1] && p[1].charAt(0) === 'o') { var bo = document.getElementById(p[1]); if (bo) bo.scrollIntoView({ block: 'center' }); }
    if (!p.length) bindSearch();
    if (p[0] === 'organograma') orgBind();
    if (p[0] === 'proposta') gpBind();
    if (p[0] === 'situacao' && sit(p[1])) track(p[1]);
  }
  function track(id) {
    S.counts[id] = count(id) + 1;
    sb.from('consultas').insert({ situacao_id: id }).then(function () {}, function () {});
  }

  /* ---------- busca ---------- */
  function bindSearch() {
    var q = document.getElementById('q'); if (!q) return;
    function run() {
      S.q = q.value; S.act = 0;
      var box = document.getElementById('results'), t = norm(q.value.trim());
      if (!t) { box.innerHTML = ''; return; }
      var hits = S.situacoes.filter(function (s) {
        var blob = norm(s.titulo + ' ' + s.pergunta + ' ' + (s.caminhos || []).map(function (c) { return c.cliente + ' ' + c.nome; }).join(' '));
        return t.split(/\s+/).every(function (w) { return blob.indexOf(w) > -1; });
      });
      box.innerHTML = '<div class="results" role="listbox">' + (hits.length ? hits.map(function (s, i) {
        return '<button class="res ' + (i === 0 ? 'act' : '') + '" data-act="open" data-id="' + esc(s.id) + '"><span class="ico c' + (i % 4) + '">' + ic(s.icone) + '</span><span><b>' + esc(s.titulo) + '</b><small>' + esc(est(s.estrategia) ? est(s.estrategia).nome + ' · ' : '') + esc(cat(s.categoria).nome) + ' · “' + esc(s.pergunta) + '”</small></span></button>';
      }).join('') : '<div class="empty">Nada encontrado para “' + esc(q.value) + '”. Tente outra palavra, ou veja todas as situações.</div>') + '</div>';
    }
    q.addEventListener('input', run);
    q.addEventListener('keydown', function (e) {
      var items = document.querySelectorAll('#results .res'); if (!items.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); S.act = (S.act + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; items.forEach(function (b, i) { b.classList.toggle('act', i === S.act); }); }
      if (e.key === 'Enter') { e.preventDefault(); go('#/situacao/' + items[S.act].getAttribute('data-id')); }
    });
    if (S.q) run();
  }

  /* ---------- ações ---------- */
  async function doLogin() {
    if (S.busy) return;
    var em = document.getElementById('em').value.trim(), pw = document.getElementById('pw').value;
    S.loginEmail = em;
    var msg = document.getElementById('lmsg'), btn = document.getElementById('lbtn');
    function show(t) { msg.innerHTML = t ? '<div class="err" role="alert">' + esc(t) + '</div>' : ''; }
    if (!/^\S+@\S+\.\S+$/.test(em)) { show('Digite o seu e-mail completo.'); return; }
    if (!pw) { show('Digite a sua senha.'); return; }
    S.busy = true; btn.disabled = true; btn.textContent = 'Entrando…'; show('');
    try {
      var r = await sb.auth.signInWithPassword({ email: em, password: pw });
      if (r.error) throw r.error;
      await loadAll();
      S.loginMsg = ''; S.loadError = '';
      S.busy = false;
      if (location.hash === '#/login') location.hash = '#/calendario'; else render();
    } catch (err) {
      S.busy = false;
      if (err && err.perfil) { await sb.auth.signOut(); resetState(); show('Sua conta existe, mas ainda não foi preparada. Fale com o seu gestor.'); }
      else show(friendly(err));
      btn.disabled = false; btn.textContent = 'Entrar';
    }
  }
  async function doLogout() {
    try { await sb.auth.signOut(); } catch (e) {}
    resetState(); S.loadError = ''; S.loginMsg = '';
    if (location.hash !== '#/login') location.hash = '#/login'; else render();
  }
  async function doPassword() {
    var a = document.getElementById('np').value, b = document.getElementById('np2').value, m = document.getElementById('pmsg');
    function show(t, ok) { m.innerHTML = '<div class="' + (ok ? 'okmsg' : 'err') + '" role="alert">' + esc(t) + '</div>'; }
    if (a.length < 8) { show('A senha precisa ter pelo menos 8 caracteres.'); return; }
    if (a !== b) { show('As duas senhas não são iguais.'); return; }
    var r = await sb.auth.updateUser({ password: a });
    if (r.error) { show(friendly(r.error)); return; }
    document.getElementById('np').value = ''; document.getElementById('np2').value = '';
    show('Senha alterada.', true);
  }
  async function doPublish() {
    if (S.busy) return;
    var d = S.draft;
    if (!d.titulo.trim()) { toast('Dê um título para a situação.'); return; }
    if (!d.pergunta.trim()) { toast('Escreva a pergunta inicial.'); return; }
    var isNew = d._for === 'novo', id = isNew ? slug(d.titulo) : d._for;
    if (isNew && sit(id)) id += '-' + Date.now().toString(36);
    var ordem = isNew ? S.situacoes.reduce(function (m, s) { return Math.max(m, s.ordem || 0); }, 0) + 1 : (sit(id).ordem || 0);
    var row = { id: id, titulo: d.titulo.trim(), categoria: d.categoria, estrategia: d.estrategia || null, etapa: +d.etapa, icone: d.icone, pergunta: d.pergunta.trim(), evite: d.evite || '', caminhos: d.caminhos, materiais: d.materiais.filter(function (m) { return m.titulo.trim(); }), ordem: ordem };
    S.busy = true;
    try {
      var r = await sb.from('situacoes').upsert(row).select();
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw new Error('row-level security');
      var saved = r.data[0];
      if (isNew) S.situacoes.push(saved); else S.situacoes = S.situacoes.map(function (s) { return s.id === id ? saved : s; });
      S.situacoes.sort(function (a, b) { return (a.ordem - b.ordem) || a.titulo.localeCompare(b.titulo); });
      S.draft = null; S.busy = false;
      toast('Publicado. Os vendedores veem a mudança ao abrir ou atualizar a página.');
      go('#/situacao/' + id);
    } catch (err) { S.busy = false; toast(friendly(err)); }
  }
  async function doDelete() {
    var id = S.draft._for;
    if (!window.confirm('Excluir esta situação? A versão fica guardada no histórico, mas some do playbook.')) return;
    try {
      var r = await sb.from('situacoes').delete().eq('id', id).select();
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw new Error('row-level security');
      S.situacoes = S.situacoes.filter(function (s) { return s.id !== id; });
      S.draft = null; toast('Situação excluída.'); go('#/');
    } catch (err) { toast(friendly(err)); }
  }

  /* ---------- eventos ---------- */
  function setPath(o, path, v) { var k = path.split('.'), r = o; for (var i = 0; i < k.length - 1; i++) r = r[k[i]]; var last = k[k.length - 1]; r[last] = (last === 'etapa') ? +v : v; }
  function syncPv() { var pv = document.getElementById('pv'); if (pv && S.draft) pv.innerHTML = previewHtml(S.draft); }
  document.addEventListener('input', function (e) { var k = e.target.getAttribute && e.target.getAttribute('data-k'); if (!k || !S.draft) return; setPath(S.draft, k, e.target.value); syncPv(); });
  document.addEventListener('change', function (e) { var k = e.target.getAttribute && e.target.getAttribute('data-k'); if (!k || !S.draft) return; setPath(S.draft, k, e.target.value); syncPv(); });
  document.addEventListener('submit', function (e) {
    if (e.target.id === 'lf') { e.preventDefault(); doLogin(); }
    else if (e.target.id === 'pf') { e.preventDefault(); doPassword(); }
  });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && S.user) { e.preventDefault(); focusSearch(); }
    if (e.key === 'Escape') { document.body.classList.remove('menu'); HV.lock = true; }
  });
  function focusSearch() { document.body.classList.remove('menu'); abrirBusca(); }
  function abrirBusca() {
    fecharBusca();
    var w = document.createElement('div'); w.id = 'busca';
    w.innerHTML = '<div class="mscrim" data-act="busca-fechar"></div><div class="mdlg bdlg" role="dialog" aria-modal="true" aria-label="Buscar situação"><label class="search">' + ic('search') + '<input id="bq" type="search" autocomplete="off" placeholder="Digite o que o cliente disse…" aria-label="Buscar situação"></label><div id="bres"></div></div>';
    document.body.appendChild(w);
    var q = document.getElementById('bq'); S.bact = 0; q.focus();
    function run() {
      var t = norm(q.value.trim()), box = document.getElementById('bres');
      if (!t) { box.innerHTML = '<p class="sub" style="margin:12px 4px 0">Escreva uma palavra, por exemplo “caro” ou “fornecedor”.</p>'; return; }
      var hits = S.situacoes.filter(function (x) {
        var blob = norm(x.titulo + ' ' + x.pergunta + ' ' + (x.caminhos || []).map(function (c) { return c.cliente + ' ' + c.nome; }).join(' '));
        return t.split(/\s+/).every(function (wd) { return blob.indexOf(wd) > -1; });
      });
      S.bact = 0;
      box.innerHTML = '<div class="results" role="listbox">' + (hits.length ? hits.map(function (x, i) {
        return '<button class="res ' + (i === 0 ? 'act' : '') + '" data-act="busca-abrir" data-id="' + esc(x.id) + '"><span class="ico c' + (i % 4) + '">' + ic(x.icone) + '</span><span><b>' + esc(x.titulo) + '</b><small>' + esc(est(x.estrategia) ? est(x.estrategia).nome + ' · ' : '') + esc(cat(x.categoria).nome) + '</small></span></button>';
      }).join('') : '<div class="empty">Nada encontrado para “' + esc(q.value) + '”. Tente outra palavra.</div>') + '</div>';
    }
    run();
    q.addEventListener('input', run);
    q.addEventListener('keydown', function (e) {
      var items = document.querySelectorAll('#bres .res');
      if (e.key === 'Escape') { fecharBusca(); return; }
      if (!items.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); S.bact = (S.bact + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; items.forEach(function (b, i) { b.classList.toggle('act', i === S.bact); }); }
      if (e.key === 'Enter') { e.preventDefault(); var id = items[S.bact].getAttribute('data-id'); fecharBusca(); go('#/situacao/' + id); }
    });
  }
  function fecharBusca() { var w = document.getElementById('busca'); if (w) w.parentNode.removeChild(w); }
  function rerenderKeepScroll() { var y = window.scrollY; var d = S.draft; render(); S.draft = d; window.scrollTo(0, y); }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-act]'); if (!b) return;
    var a = b.getAttribute('data-act'), i = +b.getAttribute('data-i');
    if (a === 'toggle') { var id = b.getAttribute('data-id'); S.openSet[id] = !S.openSet[id]; b.closest('.acc').classList.toggle('open', !!S.openSet[id]); b.setAttribute('aria-expanded', S.openSet[id] ? 'true' : 'false'); }
    else if (a === 'toggle-pb') { var body = b.nextElementSibling; S.pbOpen = body.hasAttribute('hidden'); if (S.pbOpen) body.removeAttribute('hidden'); else body.setAttribute('hidden', ''); b.setAttribute('aria-expanded', S.pbOpen ? 'true' : 'false'); b.querySelector('.chev').classList.toggle('up', S.pbOpen); }
    else if (a === 'cal-prev') calShift(-1);
    else if (a === 'cal-next') calShift(1);
    else if (a === 'cal-today') { S.cal = null; render(); }
    else if (a === 'cal-day') { if (isGestao()) { S.cal.modal = { id: null, data: b.getAttribute('data-d'), titulo: '', descricao: '', cor: 'lav', readonly: false }; rerenderKeepScroll(); } }
    else if (a === 'cal-ev') { e.stopPropagation(); var ev = S.cal.eventos.filter(function (x) { return x.id === b.getAttribute('data-id'); })[0]; if (ev) { S.cal.modal = { id: ev.id, data: ev.data, titulo: ev.titulo, descricao: ev.descricao || '', cor: ev.cor, readonly: !isGestao() }; rerenderKeepScroll(); } }
    else if (a === 'cal-close') { S.cal.modal = null; rerenderKeepScroll(); }
    else if (a === 'cal-cor') { S.cal.modal.cor = b.getAttribute('data-c'); [].forEach.call(document.querySelectorAll('.cor'), function (x) { x.classList.toggle('on', x === b); }); }
    else if (a === 'cal-save') calSave();
    else if (a === 'cal-del') calDelete();
    else if (a === 'oz-in') orgZoom(Math.round((ORG.z + 0.1) * 10) / 10);
    else if (a === 'oz-out') orgZoom(Math.round((ORG.z - 0.1) * 10) / 10);
    else if (a === 'oz-fit') orgFit();
    else if (a === 'toggle-est') {
      e.preventDefault(); e.stopPropagation();
      var eid = b.getAttribute('data-e'), box = b.closest('.est').nextElementSibling, nowOpen = box.hasAttribute('hidden');
      S.estOpen[eid] = nowOpen; if (nowOpen) box.removeAttribute('hidden'); else box.setAttribute('hidden', '');
      b.classList.toggle('up', nowOpen); b.setAttribute('aria-expanded', nowOpen ? 'true' : 'false');
    }
    else if (a === 'toggle-rot') { var rb = b.nextElementSibling; S.rotOpen = rb.hasAttribute('hidden'); if (S.rotOpen) rb.removeAttribute('hidden'); else rb.setAttribute('hidden', ''); b.setAttribute('aria-expanded', S.rotOpen ? 'true' : 'false'); b.querySelector('.chev').classList.toggle('up', S.rotOpen); }
    else if (a === 'rot-dia') { S.rotDia = i; rerenderKeepScroll(); }
    else if (a === 'rot-modo') { S.rotModo = b.getAttribute('data-m'); rerenderKeepScroll(); }
    else if (a === 'copy') { var t = b.getAttribute('data-t'); (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast('Fala copiada'); }, function () { toast('Não consegui copiar. Selecione o texto e use Ctrl C.'); }); }
    else if (a === 'mat') toast('Em breve este item abrirá o arquivo “' + b.getAttribute('data-t') + '”.');
    else if (a === 'open') go('#/situacao/' + b.getAttribute('data-id'));
    else if (a === 'open-menu') document.body.classList.add('menu');
    else if (a === 'close-menu') { document.body.classList.remove('menu'); HV.lock = true; }
    else if (a === 'focus-search') focusSearch();
    else if (a === 'busca-fechar') fecharBusca();
    else if (a === 'busca-abrir') { var bid = b.getAttribute('data-id'); fecharBusca(); go('#/situacao/' + bid); }
    else if (a === 'logout') doLogout();
    else if (a === 'retry') start();
    else if (a === 'addpath') { S.draft.caminhos.push({ nome: 'Caminho ' + (S.draft.caminhos.length + 1), cliente: '', faca: '', fala: '' }); rerenderKeepScroll(); }
    else if (a === 'rmpath') { if (S.draft.caminhos.length < 2) { toast('Mantenha pelo menos um caminho.'); return; } S.draft.caminhos.splice(i, 1); rerenderKeepScroll(); }
    else if (a === 'mv') { var dd = +b.getAttribute('data-d'), c = S.draft.caminhos, j = i + dd; if (j < 0 || j >= c.length) return; var tmp = c[i]; c[i] = c[j]; c[j] = tmp; rerenderKeepScroll(); }
    else if (a === 'addmat') { S.draft.materiais.push({ tipo: 'Modelo', titulo: '' }); rerenderKeepScroll(); }
    else if (a === 'rmmat') { S.draft.materiais.splice(i, 1); rerenderKeepScroll(); }
    else if (a === 'cancel') { var back = S.draft && S.draft._for !== 'novo' ? '#/situacao/' + S.draft._for : '#/'; S.draft = null; go(back); }
    else if (a === 'publish') doPublish();
    else if (a === 'del') doDelete();
  });
  window.addEventListener('hashchange', render);

  /* ---------- início ---------- */
  async function start() {
    S.booted = false; S.loadError = ''; render();
    try {
      var ses = (await sb.auth.getSession()).data.session;
      if (ses) await loadAll();
    } catch (err) {
      if (err && err.perfil) { await sb.auth.signOut(); resetState(); S.loginMsg = 'Sua conta existe, mas ainda não foi preparada. Fale com o seu gestor.'; }
      else if (/failed to fetch|network|load failed/i.test(String(err && err.message))) { S.loadError = 'Sem conexão com o servidor. Confira a internet e tente de novo.'; }
      else { S.loadError = 'O servidor não respondeu como esperado. Tente de novo em instantes.'; }
    }
    S.booted = true; render();
  }
  sb.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT' && S.user) { resetState(); setTimeout(render, 0); } });
  start();
})();
