import {test} from 'node:test';
import assert from 'node:assert/strict';
import {keyboardEvent,gamepadKeys,keyTransitions} from '../src/runtime/input';
test('physical keyboard codes match official craft and action events',()=>{
  for(const [code,key]of [['Digit1','KeyboardCraftspersonKey1'],['Space','KeyboardJumpKey'],['ArrowUp','KeyboardCraftspersonKey36'],['ArrowDown','KeyboardCraftspersonKey37'],['ArrowLeft','KeyboardCraftspersonKey38'],['ArrowRight','KeyboardCraftspersonKey39'],['ControlLeft','KeyboardSwitchToWalkOrRunKey'],['ControlRight','KeyboardCraftspersonKey40']]){assert.equal(keyboardEvent(code,true),key+'Down');assert.equal(keyboardEvent(code,false),key+'Up');}
  assert.equal(keyboardEvent('Unmapped',true),undefined);
});
test('standard gamepad modifier chords emit balanced transitions, not repeated downs',()=>{
  const buttons=Array.from({length:16},()=>({pressed:false}));buttons[3].pressed=true;
  const single=gamepadKeys(buttons);assert.deepEqual([...single],['ControllerCharacterSkill2Key']);buttons[4].pressed=true;
  const chord=gamepadKeys(buttons);assert.deepEqual([...chord],['ControllerCraftspersonKey4']);assert.deepEqual(keyTransitions(single,chord),['ControllerCharacterSkill2KeyUp','ControllerCraftspersonKey4Down']);assert.deepEqual(keyTransitions(chord,chord),[]);assert.deepEqual(keyTransitions(chord,new Set()),['ControllerCraftspersonKey4Up']);
});
