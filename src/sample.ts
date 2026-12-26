import { q } from "./db.js";
await q(`insert into restaurants values('s1','Sample Kitchen','Chennai','South Indian',4.4,12.97,80.15,true)
  on conflict do nothing`);
await q(`insert into dishes values('d1','s1','Masala Dosa',120,true,false,false,'{}',2,15),
  ('d2','s1','Peanut Chutney Idli',90,true,false,false,'{peanut}',1,10),
  ('d3','s1','Chicken Curry',260,false,false,false,'{}',4,25) on conflict do nothing`);
