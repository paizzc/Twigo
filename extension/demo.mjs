export function example() {
  const rows = [
    ['q',null,'user','怎样读懂一篇论文？'],
    ['a','q','assistant','先找出研究问题，再看作者用什么证据回答它。'],
    ['q2','a','user','如何快速理解实验设计？'],
    ['r','q2','assistant','列出自变量、因变量和对照组，再对应到实验图。'],
    ['q3','r','user','对照组有什么作用？'],
    ['r3','q3','assistant','对照组帮助判断观察到的差异能否归因于实验操作。\n\n## 如何设计对照？\n\n1. 确定要检验的**自变量**。\n2. 保持其他条件一致。\n\n| 分组 | 实验条件 |\n| --- | --- |\n| 实验组 | 接受干预 |\n| 对照组 | 不接受干预 |\n\n> 先比较基线，再解释组间差异。\n\n```python\ndifference = treated.mean() - control.mean()\n```'],
    ['alt','q2','assistant','也可以先读图注，按实验流程复述每张图。'],
    ['edit','a','user','如何检查论文结论？'],
    ['end','edit','assistant','检查数据是否支持结论，并找出可能的替代解释。']
  ];
  return { id:'demo', title:'分支示例 · 论文阅读', current_node:'r3',
    mapping:Object.fromEntries(rows.map(([id,parent,role,text]) =>
      [id,{parent,message:{author:{role},content:{parts:[text]}}}])) };
}

export function comparison() {
  return {id:'comparison',title:'延伸 · 实验对照',current_node:'answer',mapping:{
    ask:{parent:null,message:{author:{role:'user'},content:{parts:['怎样设计一组对照实验？']}}},
    answer:{parent:'ask',message:{author:{role:'assistant'},content:{parts:['先确定要检验的变量，再让其他条件尽量保持一致。']}}}
  }};
}
