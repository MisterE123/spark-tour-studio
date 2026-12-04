'use strict';
const { githubMethod }=require('./github.cjs');
const { localMethod }=require('./local.cjs');
function registry(options){return new Map([['github',githubMethod(options)],['local',localMethod(options)]]);}
module.exports={registry};
