import { describe,expect,it } from 'vitest';
import {readFileSync} from 'node:fs';
import { booking,createBooking,mutationResponse,scheduleSnapshot,problem,googleListPage,resolveLocal,resolveBookingInterval,intervalsOverlap,revision,scheduleRange,externalBlock } from '../src/index.js';
const f=JSON.parse(readFileSync(new URL('../../../docs/contracts/fixtures.v1.json',import.meta.url),'utf8'));
describe('versioned representative examples',()=>{
 it('parses canonical fixture messages',()=>{
  expect(createBooking.safeParse(f.create).success).toBe(true);
  expect(mutationResponse.safeParse(f.createResponse).success).toBe(true);
  expect(mutationResponse.safeParse(f.cancelResponse).success).toBe(true);
  expect(scheduleSnapshot.safeParse(f.snapshot).success).toBe(true);
  for(const p of [f.conflict,f.versionMismatch,f.validationAmbiguous]) expect(problem.safeParse(p).success).toBe(true);
  for(const p of [...f.provider.full,...f.provider.incremental,f.provider.rebuild]) expect(googleListPage.safeParse(p).success).toBe(true);
  expect(googleListPage.safeParse({items:[]}).success).toBe(false);
  expect(googleListPage.safeParse({items:[],nextPageToken:'a',nextSyncToken:'b'}).success).toBe(false);
 });
 it('rejects malformed untrusted values without throwing',()=>{
  expect(revision.safeParse('not-a-number').success).toBe(false);
  expect(revision.safeParse('99999999999999999999999999999').success).toBe(false);
  expect(scheduleRange.safeParse({from:'invalid',to:'2026-12-21T03:00:00Z',resourceIds:[]}).success).toBe(false);
  expect(booking.safeParse({...f.createResponse.booking,startAt:'invalid'}).success).toBe(false);
  expect(externalBlock.safeParse({...f.snapshot.externalBlocks[0],endAt:'invalid'}).success).toBe(false);
 });
 it('resolves the create fixture to canonical instants',()=>expect(resolveBookingInterval(createBooking.parse(f.create))).toEqual({startAt:f.createResponse.booking.startAt,endAt:f.createResponse.booking.endAt}));
 it('requires a disambiguating offset and rejects gaps',()=>{
  expect(()=>resolveLocal({local:'2026-03-08T02:30'},'America/New_York')).toThrow('LOCAL_TIME_GAP');
  expect(()=>resolveLocal({local:'2026-11-01T01:30'},'America/New_York')).toThrow('LOCAL_TIME_AMBIGUOUS');
  expect(resolveLocal({local:'2026-11-01T01:30',offset:'-04:00'},'America/New_York').toString()).toBe('2026-11-01T05:30:00Z');
  expect(resolveLocal({local:'2026-11-01T01:30',offset:'-05:00'},'America/New_York').toString()).toBe('2026-11-01T06:30:00Z');
  expect(()=>resolveLocal({local:'2026-11-01T01:30',offset:'-06:00'},'America/New_York')).toThrow('OFFSET_MISMATCH');
 });
 it('permits touching boundaries and detects a minute overlap',()=>{
  const a=booking.parse(f.createResponse.booking);
  expect(intervalsOverlap(a,{startAt:a.endAt,endAt:'2026-12-21T03:00:00Z'})).toBe(false);
  expect(intervalsOverlap(a,{startAt:'2026-12-21T01:59:00Z',endAt:'2026-12-21T03:00:00Z'})).toBe(true);
 });
 it('preserves overnight and half-hour timezone',()=>{
  expect(resolveBookingInterval({resourceId:f.resourceId,title:'Overnight',zone:'Asia/Kolkata',start:{local:'2026-12-21T23:45'},end:{local:'2026-12-22T00:15'}})).toEqual({startAt:'2026-12-21T18:15:00Z',endAt:'2026-12-21T18:45:00Z'});
 });
});
