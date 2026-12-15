// Default physical keys from the official client API KeyEventType table.
const craftCodes=['Digit1','Digit2','Digit3','Digit4','Digit5','Digit6','Digit7','Digit8','Digit9','Digit0','KeyU','KeyZ','KeyY','KeyG','KeyH','KeyI','KeyO','KeyP','KeyJ','KeyK','KeyL','KeyV','F5','F6','F7','F8','F9','F10','Backquote','Minus','Equal','BracketLeft','Comma','Period','Slash','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ControlRight','ShiftRight','Backspace','CapsLock'];
const keyboard=new Map(craftCodes.map((code,i)=>[code,`KeyboardCraftspersonKey${i+1}`]));
for(const [code,name]of Object.entries({KeyW:'MoveForward',KeyS:'MoveBackward',KeyA:'MoveLeft',KeyD:'MoveRight',ControlLeft:'SwitchToWalkOrRun',Space:'Jump',KeyX:'Drop',Tab:'OpenShortcutWheel',KeyF:'Interact',KeyE:'CharacterSkill1',KeyQ:'CharacterSkill2',KeyR:'CharacterSkill3',KeyT:'CharacterSkill4'}))keyboard.set(code,`Keyboard${name}Key`);
export function keyboardEvent(code:string,down:boolean){const key=keyboard.get(code);return key?key+(down?'Down':'Up'):undefined;}
export function gamepadKeys(buttons:readonly {pressed:boolean;value?:number}[]):Set<string>{
  const pressed=(i:number)=>Boolean(buttons[i]?.pressed||(buttons[i]?.value??0)>.5),keys=new Set<string>();
  if(pressed(4)){
    for(const [index,number]of [[3,4],[2,5],[0,6],[12,7],[15,8],[14,9],[13,10],[5,11],[6,12],[7,13],[10,14]])if(pressed(index))keys.add(`ControllerCraftspersonKey${number}`);
  }else{
    for(const [index,number]of [[14,1],[13,2],[6,3]])if(pressed(index))keys.add(`ControllerCraftspersonKey${number}`);
    for(const [index,name]of [[5,'Sprint'],[0,'Jump'],[2,'Interact'],[1,'NormalAttack'],[7,'CharacterSkill1'],[3,'CharacterSkill2'],[12,'CharacterSkill3'],[15,'CharacterSkill4']] as const)if(pressed(index))keys.add(`Controller${name}Key`);
  }
  return keys;
}
export function keyTransitions(previous:Set<string>,next:Set<string>){return[...[...previous].filter(k=>!next.has(k)).map(k=>k+'Up'),...[...next].filter(k=>!previous.has(k)).map(k=>k+'Down')];}
