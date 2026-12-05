'use strict';
const {Verifier,toTrustMaterial,toSignedEntity}=require('@sigstore/verify');
const {bundleFromJSON}=require('@sigstore/bundle');
const {TrustedRoot}=require('@sigstore/protobuf-specs');
const root=TrustedRoot.fromJSON(require('../work/trust-root.json'));
const verifier=new Verifier(toTrustMaterial(root),{ctlogThreshold:1,tlogThreshold:1});
exports.verifyRelease=(version, manifest, proof)=>{
  const identity='https://github.com/opokugen/softbill-desktop-releases/.github/workflows/desktop-update.yml@refs/heads/desktop/in-place-updates-'+version;
  verifier.verify(toSignedEntity(bundleFromJSON(proof),manifest),{
    subjectAlternativeName:'^'+identity.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$', extensions:{issuer:'https://token.actions.githubusercontent.com'}
  });
};
