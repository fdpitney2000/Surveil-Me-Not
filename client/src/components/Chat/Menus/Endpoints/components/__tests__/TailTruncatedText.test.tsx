import { render, screen } from '@testing-library/react';
import { fitTailText, TailTruncatedText } from '../TailTruncatedText';

const MODEL_ID = 'deepseek/deepseek-v4.1-flash-1214';

describe('fitTailText', () => {
  it('returns the full text when it fits', () => {
    expect(fitTailText(MODEL_ID, () => true)).toBe(MODEL_ID);
  });

  it('keeps the end of the text, prefixed with an ellipsis, when it overflows', () => {
    const fits = (candidate: string) => candidate.length <= 10;
    const result = fitTailText(MODEL_ID, fits);

    expect(result.startsWith('\u2026')).toBe(true);
    expect(result.endsWith('1214')).toBe(true);
    expect(result.length).toBeLessThanOrEqual(10);
    expect(result.length).toBeGreaterThan(2);
  });

  it('falls back to the ellipsis alone when no suffix fits', () => {
    expect(fitTailText(MODEL_ID, (candidate) => candidate === '')).toBe('\u2026');
  });
});

describe('TailTruncatedText', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders the tail with a leading ellipsis when the container is too narrow', () => {
    jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(80);
    jest.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return (this.textContent?.length ?? 0) * 8;
    });

    render(<TailTruncatedText text={MODEL_ID} />);
    const visible = screen.getByTitle(MODEL_ID);

    expect(visible.textContent).toMatch(/^\u2026.*1214$/);
    expect(visible.textContent!.length).toBeLessThanOrEqual(10);
  });

  it('renders the full text when it fits', () => {
    jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    jest.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return (this.textContent?.length ?? 0) * 8;
    });

    render(<TailTruncatedText text={MODEL_ID} />);

    expect(screen.getByTitle(MODEL_ID).textContent).toBe(MODEL_ID);
  });
});
