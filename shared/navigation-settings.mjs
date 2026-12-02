import {z} from 'zod';
export const DEFAULT_WALK_HEIGHT=1.7;
// The step height is the gap the walker's spring keeps between the floor and
// the walking capsule (shared/voxel/walker.mjs `hover`): anything lower passes
// under the capsule, so it is the tallest step a visitor walks over. Much
// above half a metre the capsule would float over furniture; much below 10 cm
// it would catch on the lumps of a scanned floor. Older tours stored 0 to 1 m
// (default 0.5334), which the schema still reads; walkStepHeight brings any
// stored value into the range used.
export const DEFAULT_WALK_STEP_HEIGHT=.3,MIN_WALK_STEP_HEIGHT=.1,MAX_WALK_STEP_HEIGHT=.5;
export function walkStepHeight(value){return Number.isFinite(value)?Math.min(MAX_WALK_STEP_HEIGHT,Math.max(MIN_WALK_STEP_HEIGHT,value)):DEFAULT_WALK_STEP_HEIGHT;}
export const NavigationSettingsSchema=z.object({baseSpeed:z.number().finite().min(.1).max(100).default(2),walkHeight:z.number().finite().min(1).max(2.4).optional(),walkStepHeight:z.number().finite().min(0).max(1).optional()});
export function movementSpeed(project,scene,visitorMultiplier=1){return (project?.navigation?.baseSpeed??2)*(scene?.speedMultiplier??1)*visitorMultiplier;}
export function walkingSettings(project,scene){return {height:scene?.walkHeight??project?.navigation?.walkHeight??DEFAULT_WALK_HEIGHT,stepHeight:walkStepHeight(scene?.walkStepHeight??project?.navigation?.walkStepHeight)};}
export function vrWorldScale(scene,view){return (scene?.vrScale??1)*(view?.vrScale??1);}
