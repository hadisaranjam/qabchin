import test from 'node:test';
import assert from 'node:assert/strict';
import {lockCredential,unlockCredential} from '../web/vault.mjs';
test('credential vault contains no plaintext and rejects wrong password/tampering',async()=>{
  const secret={token:'github_pat_test_secret',repo:'owner/private'},vault=await lockCredential(secret,'correct-password');
  assert.ok(!JSON.stringify(vault).includes(secret.token));assert.deepEqual(await unlockCredential(vault,'correct-password'),secret);
  await assert.rejects(()=>unlockCredential(vault,'incorrect-password'));await assert.rejects(()=>lockCredential(secret,'short'));
  const damaged={...vault,cipher:vault.cipher.slice(0,-10)+'AAAAAAAAAA'};await assert.rejects(()=>unlockCredential(damaged,'correct-password'));
  await assert.rejects(()=>unlockCredential(null,'correct-password'));
});
