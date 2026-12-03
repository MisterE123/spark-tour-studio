export function stick(axes){const offset=axes.length>=4?2:0;const dead=n=>!Number.isFinite(n)||Math.abs(n)<.18?0:Math.sign(n)*Math.min(1,(Math.min(1,Math.abs(n))-.18)/.82);return [dead(axes[offset]),dead(axes[offset+1])];}
export function xrMotion(sources,mode,swap=false){const motion={strafe:0,forward:0,lift:0,turn:0};for(const source of sources){if(!source.gamepad)continue;const [x,y]=stick(source.gamepad.axes);const hand=swap?(source.handedness==='left'?'right':'left'):source.handedness;if(mode==='fly'){if(hand==='left'){motion.strafe=x;motion.forward=y;}else if(hand==='right'){motion.turn=x;motion.lift=-y;}}else {if(hand==='left'&&(mode==='explore'||mode==='jumps')){motion.strafe=x;motion.forward=y;}else if(hand==='right')motion.turn=x;}}return motion;}

// In tracking-space metres: pull the scene right to turn the view left. Snap mode
// consumes one step of motion at a time; smooth mode follows the displacement.
export function xrPinchTurn(delta,snap){
 if(!Number.isFinite(delta)||Math.abs(delta)<(snap?.10:.006))return {angle:0,consumed:0};
 if(snap)return {angle:Math.sign(delta)*Math.PI/6,consumed:Math.sign(delta)*.10};
 return {angle:Math.max(-.15,Math.min(.15,delta))*Math.PI/.60,consumed:delta};
}
