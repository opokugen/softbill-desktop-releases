'use strict';
const {MANIFEST, MIRROR} = require('./updates.cjs');
const {allow} = require('./update-package.cjs');

// Validate each hop before sending it. Node fetch preserves the response URL
// used by the release verifier and runs independently of the workspace session.
function createReleaseFetch(candidate, target) {
  return async function releaseFetch(url, options = {}) {
    const version = candidate()?.version;
    for (let redirects = 0; redirects <= 5; redirects++) {
      if (url !== MANIFEST && url !== MIRROR && !(version && allow(url,version,target)))
        throw Error('Unexpected release destination.');
      const response = await globalThis.fetch(url,{...options,redirect:'manual',credentials:'omit'});
      if (![301,302,303,307,308].includes(response.status)) return response;
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location || options.redirect !== 'follow') throw Error('Unexpected release redirect.');
      url = new URL(location,url).href;
    }
    throw Error('Too many release redirects.');
  };
}
module.exports = {createReleaseFetch};
