'use strict';
const { githubMethod }=require('./github.cjs');
const { cloudflareMethod }=require('./cloudflare.cjs');
const { localMethod }=require('./local.cjs');
function registry(options){return new Map([['github',githubMethod(options)],['local',localMethod(options)],['cloudflare',cloudflareMethod(options)]]);}
module.exports={registry};
