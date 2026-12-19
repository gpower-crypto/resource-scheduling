// @vitest-environment jsdom
import React,{useState} from 'react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {render,screen,fireEvent,cleanup} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {Editor} from '../../apps/web/src/main';
import type {BookingFields,Resource,Problem} from '../../packages/contracts/src/index';
const rid='20000000-0000-4000-8000-000000000001';
const resource={id:rid,name:'Studio A',group:'Studio',zone:'America/New_York',archived:false,version:'1',syncStatus:'UNMAPPED'} as Resource;
const fields:BookingFields={resourceId:rid,title:'Planning',zone:'America/New_York',start:{local:'2026-11-01T01:30'},end:{local:'2026-11-01T03:00'}};
beforeEach(()=>{if(!HTMLDialogElement.prototype.showModal)HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};if(!HTMLDialogElement.prototype.close)HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};});
afterEach(()=>cleanup());
function Harness({initial=fields,conflict=null,onSave=vi.fn(),onClose=vi.fn()}:{initial?:BookingFields;conflict?:Problem|null;onSave?:()=>void;onClose?:()=>void}){const [draft,setDraft]=useState<Parameters<typeof Editor>[0]['draft']>({id:'30000000-0000-4000-8000-000000000001',original:null,fields:initial,mode:'create'});return <Editor draft={draft} setDraft={setDraft} resources={[resource]} zone={initial.zone} conflict={conflict} saveBusy={false} onClose={onClose} onSave={onSave} onSuggest={()=>{}} onUseLatest={()=>{}}/>}
describe('actual booking editor',()=>{
 it('disambiguates the repeated hour and reports elapsed duration',async()=>{const user=userEvent.setup();const save=vi.fn();render(<Harness onSave={save}/>);expect(screen.getByText('Choose valid times',{exact:false})).toBeTruthy();await user.selectOptions(screen.getByLabelText('Which occurrence?'),'-04:00');expect(screen.getByText('Elapsed duration: 150 minutes')).toBeTruthy();await user.click(screen.getByRole('button',{name:'Save booking'}));expect(save).toHaveBeenCalledTimes(1);});
 it('rejects a nonexistent spring-forward local time without submitting',()=>{const save=vi.fn();render(<Harness initial={{...fields,start:{local:'2026-03-08T02:30'},end:{local:'2026-03-08T04:00'}}} onSave={save}/>);fireEvent.submit(screen.getByRole('dialog').querySelector('form')!);expect(save).not.toHaveBeenCalled();expect(screen.getByRole('alert').textContent).toContain('does not exist');});
 it('retains the proposed title on a conflict and supports cancellation',async()=>{const user=userEvent.setup();const close=vi.fn();render(<Harness conflict={{requestId:'test',code:'BOOKING_OVERLAP',message:'Resource is already booked.'}} onClose={close}/>);expect(screen.getByRole('alert').textContent).toContain('Resource is already booked.');expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Planning');await user.click(screen.getByRole('button',{name:'Cancel',exact:true}));expect(close).toHaveBeenCalledTimes(1);});
});
