// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Tour } from '../components/mapa/Tour';

const rect = (left: number): DOMRect => ({ left, top: 100, width: 300, height: 80, right: left + 300, bottom: 180, x: left, y: 100, toJSON: () => ({}) });

let actual = rect(-400);
let objetivo: HTMLElement;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
  objetivo = document.createElement('div');
  objetivo.dataset.tour = 'buscador';
  objetivo.getBoundingClientRect = () => actual;
  document.body.appendChild(objetivo);
});
afterEach(() => {
  cleanup();
  objetivo.remove();
});

const foco = () => screen.getByRole('dialog').firstElementChild as HTMLElement;

describe('Recorrido guiado', () => {
  it('vuelve a medir el elemento cuando termina la animación del panel', () => {
    actual = rect(-400); // el panel todavía está entrando desde la izquierda
    render(<Tour />);
    actual = rect(20); // el panel ya terminó de deslizarse
    act(() => {
      objetivo.dispatchEvent(new Event('transitionend', { bubbles: true }));
    });
    expect(foco().style.left).toBe('14px');
  });

  it('sigue al elemento si el panel se desplaza', () => {
    actual = rect(20);
    render(<Tour />);
    actual = { ...rect(20), top: 40, y: 40, bottom: 120 };
    act(() => {
      objetivo.dispatchEvent(new Event('scroll'));
    });
    expect(foco().style.top).toBe('34px');
  });
});
