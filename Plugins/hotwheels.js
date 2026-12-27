let mergedCommands = ["hotwheels","hw"];

export default {

name:"hotwheels",
alias:[...mergedCommands],
uniquecommands:[...mergedCommands],
description:"Get random Hot Wheels",

start: async (Apex,m,{inputCMD})=>{

switch(inputCMD){

case "hotwheels":
case "hw":

try{

const res = await fetch("https://hot-wheels-rugs.onrender.com/api/random")
const data = await res.json()

const image = data.imgUrl

await Apex.sendMessage(
m.from,
{
image:{url:image},
caption:`🏎 A.P.E.X Bot Hot Wheels

Name: ${data.name}
Model: ${data.model}
Series: ${data.series}
Year: ${data.year}`
},
{ quoted:m }
)

}catch(e){

await Apex.sendMessage(
m.from,
{ text:"❌ A.P.E.X Bot failed to fetch Hot Wheels."},
{ quoted:m }
)

}

break

default:
break

}

}

}