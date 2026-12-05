'use strict';
const {Verifier,toTrustMaterial,toSignedEntity}=require('@sigstore/verify');
const {bundleFromJSON}=require('@sigstore/bundle');
const {TrustedRoot}=require('@sigstore/protobuf-specs');
const root=TrustedRoot.fromJSON(require('../work/trust-root.json'));
const verifier=new Verifier(toTrustMaterial(root),{ctlogThreshold:1,tlogThreshold:1});
exports.verifyRelease=(version, manifest, proof)=>{
  const identity='https://github.com/opokugen/softbill-desktop-releases/.github/workflows/desktop-update.yml@refs/heads/desktop/in-place-updates-'+version;
  if(!Buffer.isBuffer(manifest)||proof?.dsseEnvelope||!proof?.messageSignature)throw Error('Expected a signature over the release manifest.');
  const hash=proof.messageSignature.messageDigest;
  const expected=require('node:crypto').createHash('sha256').update(manifest).digest('base64');
  if(hash?.algorithm!=='SHA2_256'||hash.digest!==expected)throw Error('Release manifest digest mismatch.');
  const bundle=bundleFromJSON(proof);
  if(bundle.content.$case!=='messageSignature')throw Error('Unsupported update signature.');
  verifier.verify(toSignedEntity(bundle,manifest),{
    subjectAlternativeName:'^'+identity.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$', extensions:{issuer:'https://token.actions.githubusercontent.com'}
  });
};
