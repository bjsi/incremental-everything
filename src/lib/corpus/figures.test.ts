/**
 * Send Image to Corpus: the images of a Rem and what was drawn on them. Run with `npm test`.
 */
import '../sdk_test_env';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { imagesOf } from './figures';

const drawn = {
  i: 'i',
  url: '%LOCAL_FILE%fig.png',
  width: 632,
  height: 812,
  drawingData: { items: [], itemRemIds: ['VPT9XRJpuAKeKkwOx'], bounds: { type: 'fixed', width: 632, height: 812 } },
};
const plain = { i: 'i', url: '%LOCAL_FILE%other.png' };
const empty = { i: 'i', url: '%LOCAL_FILE%blank.png', drawingData: { items: [], itemRemIds: [], bounds: { type: 'fixed' } } };

describe('imagesOf', () => {
  it('keeps the drawing reference of a drawn-on image, none for a plain one', () => {
    const got = imagesOf(['Figure 5.5 ', drawn, '\n'] as any, [plain, empty] as any);
    assert.deepEqual(got, [
      { url: drawn.url, drawing: { itemRemIds: ['VPT9XRJpuAKeKkwOx'], items: [], bounds: drawn.drawingData.bounds } },
      { url: plain.url, drawing: null },
      { url: empty.url, drawing: null },
    ]);
  });
  it('lists a file once, with its drawing when one place has it', () => {
    const got = imagesOf([{ ...drawn, drawingData: undefined }] as any, [drawn] as any);
    assert.equal(got.length, 1);
    assert.deepEqual(got[0].drawing?.itemRemIds, ['VPT9XRJpuAKeKkwOx']);
  });
  it('has nothing for no text', () => assert.deepEqual(imagesOf(undefined, undefined), []));
});
