// Layout padrão da Gamepad API (nomes do controle Xbox).
export const BOTAO = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7,
  view: 8, menu: 9, ls: 10, rs: 11, cima: 12, baixo: 13, esquerda: 14, direita: 15 };

export function analogico(x = 0, y = 0) {
  const tamanho = Math.hypot(x, y), zona = 0.16;
  if (tamanho <= zona) return [0, 0];
  const escala = (Math.min(tamanho, 1) - zona) / ((1 - zona) * tamanho);
  return [x * escala, y * escala];
}

export function criarLeitor() {
  let anterior = [], bloqueados = [], indice = null;
  return {
    bloquearSegurados() { bloqueados = anterior.slice(); },
    ler(lista) {
      const controle = Array.from(lista || []).find(c => c?.connected && c.mapping === 'standard');
      if (!controle) { anterior = []; bloqueados = []; indice = null; return null; }
      const botoes = controle.buttons.map(b => b.pressed);
      if (controle.index !== indice) { bloqueados = botoes.slice(); indice = controle.index; }
      const novos = botoes.map((v, i) => v && !anterior[i] && !bloqueados[i]);
      bloqueados = bloqueados.map((v, i) => v && botoes[i]);
      anterior = botoes;
      return {
        segurou: nome => !!botoes[BOTAO[nome]] && !bloqueados[BOTAO[nome]],
        apertou: nome => !!novos[BOTAO[nome]],
        movimento: analogico(controle.axes[0], controle.axes[1]),
        mira: analogico(controle.axes[2], controle.axes[3])
      };
    }
  };
}

// Cima/baixo mudam o foco; esquerda/direita ajustam a opção selecionada.
export function navegarMenu(painel, controle, padrao, confirmar) {
  const p = controle.apertou;
  if (!['a', 'cima', 'baixo', 'esquerda', 'direita'].some(p)) return;
  const itens = Array.from(painel.querySelectorAll('button, select, input:not([readonly]), summary, a[href]'))
    .filter(el => !el.disabled && el.getClientRects().length);
  if (!itens.length) return;
  let el = document.activeElement;
  if (!itens.includes(el)) {
    el = itens.includes(padrao) ? padrao : itens[0];
    el.focus();
    if (!p('a')) return;
  }
  const horizontal = Number(p('direita')) - Number(p('esquerda'));
  if (horizontal && el.tagName === 'SELECT') {
    el.selectedIndex = Math.max(0, Math.min(el.options.length - 1, el.selectedIndex + horizontal));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } else if (horizontal && el.type === 'range') {
    if (horizontal > 0) el.stepUp(); else el.stepDown();
    el.dispatchEvent(new Event('input', { bubbles: true }));
  } else if (p('a')) {
    confirmar(el);
  } else {
    const passo = horizontal || (p('baixo') ? 1 : -1);
    itens[(itens.indexOf(el) + passo + itens.length) % itens.length].focus();
  }
}
