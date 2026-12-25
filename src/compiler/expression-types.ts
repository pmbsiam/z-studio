import type { ZDiagnostic, ZPosition } from "./types";
export type ZValueType = "string" | "number" | "boolean" | "null" | "unknown";
export type ZExpression =
 | { kind:"literal"; value:string|number|boolean|null; location:ZPosition }
 | { kind:"reference"; name:string; location:ZPosition }
 | { kind:"unary"; operator:"+"|"-"; operand:ZExpression; location:ZPosition }
 | { kind:"binary"; operator:"+"|"-"|"*"|"/"|"%"; left:ZExpression; right:ZExpression; location:ZPosition };
export type ZExpressionResult = { type:ZValueType; diagnostics:ZDiagnostic[] };
function issue(code:string,message:string,at:ZPosition):ZDiagnostic {
 return {code,severity:"error",message,start:at,end:{...at,column:at.column+1,offset:at.offset+1}};
}
/** Type-checks AST supplied by a future approved parser; defines no new Z source grammar. */
export function validateZExpression(expression:ZExpression, environment:ReadonlyMap<string,ZValueType>):ZExpressionResult {
 const diagnostics:ZDiagnostic[]=[];
 const visit=(node:ZExpression):ZValueType=>{
  if(!node||typeof node!=="object"||!node.location){diagnostics.push(issue("Z3200","Malformed expression node.",{file:"<expression>",line:1,column:1,offset:0}));return "unknown";}
  switch(node.kind){
   case "literal":
    if(node.value===null)return "null";
    if(typeof node.value==="string"||typeof node.value==="boolean")return typeof node.value as ZValueType;
    if(typeof node.value==="number"&&Number.isFinite(node.value))return "number";
    diagnostics.push(issue("Z3201","Expression literal must be finite and typed.",node.location));return "unknown";
   case "reference":{
    if(typeof node.name!=="string"||!/^[A-Za-z][A-Za-z0-9]*$/.test(node.name)){diagnostics.push(issue("Z3202","Invalid case-sensitive expression symbol.",node.location));return "unknown";}
    const type=environment.get(node.name);if(!type){diagnostics.push(issue("Z3203",'Unknown expression symbol "'+node.name+'".',node.location));return "unknown";}return type;
   }
   case "unary":{
    const t=visit(node.operand);if(t!=="number"&&t!=="unknown"){diagnostics.push(issue("Z3204","Unary arithmetic requires a numeric operand.",node.location));return "unknown";}return t;
   }
   case "binary":{
    const a=visit(node.left),b=visit(node.right);
    if(node.operator==="+"&&a==="string"&&b==="string")return "string";
    if(a==="unknown"||b==="unknown")return "unknown";
    if(a!=="number"||b!=="number"){diagnostics.push(issue("Z3205","Arithmetic requires numeric operands; + also permits two strings.",node.location));return "unknown";}
    return "number";
   }
   default:diagnostics.push(issue("Z3206","Unsupported expression node or operator.",expression.location));return "unknown";
  }
 };
 return {type:visit(expression),diagnostics};
}
