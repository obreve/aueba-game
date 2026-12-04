import test from 'node:test';
import assert from 'node:assert/strict';
import { analogico, BOTAO, criarLeitor } from '../public/controle.js';

function controle() {
  return { index: 0, mapping: 'standard', connected: true, axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
}

test('analógico filtra o repouso, preserva a intensidade e limita diagonais', () => {
  assert.deepEqual(analogico(0.1, -0.1), [0, 0]);
  assert.deepEqual(analogico(), [0, 0]);
  assert.ok(Math.abs(analogico(0, -0.58)[1] + 0.5) < 1e-10);
  assert.ok(Math.abs(Math.hypot(...analogico(1, 1)) - 1) < 1e-10);
});

test('Y é um toque único e RT distingue apertar, segurar e soltar', () => {
  const leitor = criarLeitor(), c = controle();
  leitor.ler([c]);
  c.buttons[BOTAO.y].pressed = c.buttons[BOTAO.rt].pressed = true;
  const toque = leitor.ler([c]);
  assert.ok(toque.apertou('y') && toque.apertou('rt'));
  const mantido = leitor.ler([c]);
  assert.ok(!mantido.apertou('y') && !mantido.apertou('rt') && mantido.segurou('rt'));
  c.buttons[BOTAO.rt].pressed = false;
  assert.equal(leitor.ler([c]).segurou('rt'), false);
});

test('troca de tela e reconexão exigem soltar o botão antes de reativá-lo', () => {
  const leitor = criarLeitor(), c = controle();
  leitor.ler([c]); c.buttons[BOTAO.rt].pressed = true; leitor.ler([c]);
  leitor.bloquearSegurados();
  assert.equal(leitor.ler([c]).segurou('rt'), false);
  assert.equal(leitor.ler([null]), null);
  assert.equal(leitor.ler([c]).segurou('rt'), false);
  c.buttons[BOTAO.rt].pressed = false; leitor.ler([c]);
  c.buttons[BOTAO.rt].pressed = true;
  assert.equal(leitor.ler([c]).apertou('rt'), true);
});

test('ignora slots vazios e dispositivos fora do mapeamento padrão', () => {
  const leitor = criarLeitor(), c = controle();
  assert.equal(leitor.ler(), null);
  assert.equal(leitor.ler([{ ...c, mapping: '' }]), null);
  assert.equal(leitor.ler([{ ...c, connected: false }]), null);
  assert.ok(leitor.ler([null, c]));
});
