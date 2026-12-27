import {test} from 'node:test';
import assert from 'node:assert/strict';
import {terrainPreview} from '../territorial.js';

test('MDT público conserva orientación norte-sur, muestra los centros y descarta vacíos',()=>{
  const grid={ncols:2,nrows:2,xllcorner:-5,yllcorner:40,cellsizeX:.02,cellsizeY:.01,noData:-9999,values:[37,39,33,34]};
  assert.deepEqual(terrainPreview(grid),{width:2,height:2,west:-4.99,north:40.015,dx:.02,dy:.01,values:[37,39,33,34]});
  assert.equal(terrainPreview({...grid,values:[37,39,-9999,34]}),null);
});

test('MDT público limita la carga antes de enviarla al visor',()=>{
  const grid={ncols:512,nrows:256,xllcorner:0,yllcorner:0,cellsizeX:1,cellsizeY:1,values:Array.from({length:512*256},(_,i)=>i)};
  const view=terrainPreview(grid);
  assert.equal(view.width,256);
  assert.equal(view.height,128);
  assert.equal(view.values[256],1024);
  assert.equal(view.dx,2);
});
