'use strict';
const { githubMethod }=require('./github.cjs');
function registry(options){return new Map([['github',githubMethod(options)]]);}
module.exports={registry};
