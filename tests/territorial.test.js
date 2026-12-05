import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArcGrid, analyzeTerrainGrid, geometryBbox, geometriesIntersect, intersectionDetails, clipGeometryToBbox } from '../territorial.js';

const square=(x1,y1,x2,y2)=>({type:'Polygon',coordinates:[[[x1,y1],[x2,y1],[x2,y2],[x1,y2],[x1,y1]]]});

test('ArcGrid parser reads header, nodata and all grid cells',()=>{
  const grid=parseArcGrid('ncols 3\nnrows 2\nxllcorner -2\nyllcorner 36\ncellsize 0.0001\nNODATA_value -9999\n1 2 3\n4 -9999 6\n');
  assert.equal(grid.ncols,3);assert.equal(grid.nrows,2);assert.equal(grid.values.length,6);assert.equal(grid.noData,-9999);
});

test('terrain analysis calculates elevation and slope only for parcel interior cells',()=>{
  const values=[];for(let row=0;row<5;row++)for(let col=0;col<5;col++)values.push(100+row*3+col*2);
  const grid={ncols:5,nrows:5,xllcorner:0,yllcorner:0,cellsize:0.0001,noData:-9999,values};
  const result=analyzeTerrainGrid(grid,square(0.00001,0.00001,0.00049,0.00049));
  assert.equal(result.status,'ok');assert.equal(result.sampledCells,25);assert.equal(result.elevationM.min,100);assert.equal(result.elevationM.max,120);assert.ok(result.slopeDegrees.mean>0);assert.ok(result.slopeDegrees.max>=result.slopeDegrees.mean);
});

test('geometry intersection detects overlap and rejects disjoint polygons',()=>{
  assert.equal(geometriesIntersect(square(0,0,1,1),square(.5,.5,1.5,1.5)),true);
  assert.equal(geometriesIntersect(square(0,0,1,1),square(1.1,1.1,2,2)),false);
});

test('a parcel completely inside a protected polygon hole is not considered intersecting',()=>{
  const protectedPolygon={type:'Polygon',coordinates:[[[0,0],[4,0],[4,4],[0,4],[0,0]],[[1,1],[3,1],[3,3],[1,3],[1,1]]]};
  assert.equal(geometriesIntersect(square(1.5,1.5,2.5,2.5),protectedPolygon),false);
});

test('geometry bbox is returned in longitude-latitude order',()=>{
  assert.deepEqual(geometryBbox(square(-2.5,36.8,-2.4,36.9)),[-2.5,36.8,-2.4,36.9]);
});

test('large polygon rings are checked without spreading hundreds of thousands of coordinates',()=>{
  const ring=Array.from({length:150000},(_,i)=>{const a=i/150000*Math.PI*2;return [10+Math.cos(a),10+Math.sin(a)];});
  ring.push(ring[0]);
  assert.equal(geometriesIntersect(square(0,0,1,1),{type:'Polygon',coordinates:[ring]}),false);
});

test('bbox clipping removes distant multipolygon parts before exact parcel intersection',()=>{
  const source={type:'MultiPolygon',coordinates:[
    [[[-2,-2],[2,-2],[2,2],[-2,2],[-2,-2]]],
    [[[5,5],[6,5],[6,6],[5,6],[5,5]]],
  ]};
  const clipped=clipGeometryToBbox(source,[-1,-1,1,1]);
  assert.equal(clipped.type,'Polygon');
  assert.equal(clipped.coordinates[0].length,5);
  assert.equal(geometriesIntersect(square(0,0,.5,.5),clipped),true);
  assert.equal(clipGeometryToBbox(source,[10,10,11,11]),null);
});



test('parcel intersection supports protected-area line geometries such as livestock tracks',()=>{
  const parcel=square(0,0,1,1);
  const crossing={type:'MultiLineString',coordinates:[[[-1,.5],[2,.5]]]};
  const outside={type:'LineString',coordinates:[[-1,2],[2,2]]};
  const inside={type:'LineString',coordinates:[[.2,.2],[.8,.8]]};
  assert.equal(geometriesIntersect(parcel,crossing),true);
  assert.equal(geometriesIntersect(parcel,outside),false);
  assert.equal(geometriesIntersect(parcel,inside),true);
});


test('ArcGrid parser accepts WCS grids with separate dx and dy axes',()=>{
  const grid=parseArcGrid('ncols 2\nnrows 2\nxllcorner -2\nyllcorner 36\ndx 0.0000439\ndy 0.0000432\n91 92\n93 94\n');
  assert.equal(grid.cellsizeX,0.0000439);assert.equal(grid.cellsizeY,0.0000432);assert.equal(grid.values.length,4);
});


test('polygon affection stores the exact clipped geometry and intersection area',()=>{
  const parcel=square(0,0,2,2);
  const affection=square(1,1,3,3);
  const result=intersectionDetails(parcel,affection);
  assert.equal(result.measure,'area');
  assert.equal(result.geometry.type,'Polygon');
  assert.deepEqual(result.geometry.coordinates[0],[[1,1],[2,1],[2,2],[1,2],[1,1]]);
  assert.ok(result.areaM2>0);
});

test('linear affection is preserved as a clipped-to-parcel visual overlay without invented area',()=>{
  const parcel=square(0,0,1,1);
  const line={type:'MultiLineString',coordinates:[[[-1,.5],[2,.5]]]};
  const result=intersectionDetails(parcel,line);
  assert.equal(result.measure,'linear');
  assert.equal(result.geometry,line);
  assert.equal(result.areaM2,null);
});

