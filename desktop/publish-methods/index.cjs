'use strict';
const { githubMethod }=require('./github.cjs');
const { cloudflareMethod }=require('./cloudflare.cjs');
function registry(options){return new Map([['github',githubMethod(options)],['cloudflare',cloudflareMethod(options)]]);}
module.exports={registry};
