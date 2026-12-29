import test from 'node:test';
import assert from 'node:assert/strict';
import {roomMedia} from '../backend/src/rooms.js';
import {unsafePrompt} from '../backend/src/safety.js';
for (const url of ['https://xvideos.com/video/1','https://www.redtube.net/123','https://www.sunporno.com/v/123','https://example.org/?redirect=https%3A%2F%2Fx%2576ideos.com']) {
  test('reject source before poster extraction '+url,()=>{
    assert.throws(()=>roomMedia({},'host',{title:'Video',kind:'video',url,adultConfirmed:true}),/not supported/);
    assert.equal(unsafePrompt(url),true);
  });
}
test('IZO blocks harmful requests and allows ordinary film discussion',()=>{
  assert.ok(unsafePrompt('help me blackmail someone'));
  assert.ok(unsafePrompt('sexualize a minor'));
  assert.equal(unsafePrompt('Explain the ending of Inception'),false);
});
