export class DocumentHistory<T>{
  private past:T[]=[];private future:T[]=[];
  constructor(public value:T){}
  commit(next:T){this.past.push(structuredClone(this.value));this.value=structuredClone(next);this.future=[];if(this.past.length>100)this.past.shift();return this.value;}
  undo(){if(!this.past.length)return this.value;this.future.push(this.value);this.value=this.past.pop()!;return this.value;}
  redo(){if(!this.future.length)return this.value;this.past.push(this.value);this.value=this.future.pop()!;return this.value;}
  get canUndo(){return this.past.length>0;}get canRedo(){return this.future.length>0;}
}
