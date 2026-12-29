
import { supabase } from './supabase.js';

/* PSM MANAGEMENT MODULES — additive extension; preserves existing dashboard modules */
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = (v) => v ? new Date(v).toLocaleString('en-ZA',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}) : '—';
let operations=[], promotions=[], enquiries=[], staff=[], tenants=[], leasing=[], events=[];
let currentUser=null, currentRole='staff';

function msg(id,text,type='info'){const el=$(id);if(!el)return;el.textContent=text;el.className='module-message show '+type;}
function csvDownload(filename, rows){
  const csv=rows.map(row=>row.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\r\n');
  const blob=new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8;'});
  const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
}
function makeModal(id,title,fields,values={}){
  const old=$(id);if(old)old.remove();
  const backdrop=document.createElement('div');backdrop.className='modal-backdrop open';backdrop.id=id;
  const form=document.createElement('form');form.className='modal';form.id=id+'Form';
  const head=document.createElement('div');head.className='modal-head';head.innerHTML=`<div class="modal-title">${esc(title)}</div><button type="button" class="modal-close" aria-label="Close">×</button>`;form.appendChild(head);
  const grid=document.createElement('div');grid.className='form-grid';
  for(const f of fields){const wrap=document.createElement('div');wrap.className='form-field'+(f.full?' full':'');const label=document.createElement('label');label.textContent=f.label+(f.required?' *':'');label.htmlFor=id+'_'+f.name;wrap.appendChild(label);let input;
    if(f.type==='textarea'){input=document.createElement('textarea');}
    else if(f.type==='select'){input=document.createElement('select');for(const opt of f.options){const o=document.createElement('option');o.value=opt;o.textContent=opt;input.appendChild(o);}}
    else{input=document.createElement('input');input.type=f.type||'text';}
    input.id=id+'_'+f.name;input.name=f.name;if(f.required)input.required=true;if(f.maxLength)input.maxLength=f.maxLength;if(f.placeholder)input.placeholder=f.placeholder;if(f.min)input.min=f.min;if(f.value!==undefined)input.value=f.value;else if(values[f.name]!==undefined&&values[f.name]!==null)input.value=values[f.name];wrap.appendChild(input);grid.appendChild(wrap);
  }
  form.appendChild(grid);const actions=document.createElement('div');actions.className='modal-actions';actions.innerHTML='<button type="button" class="btn cancel">Cancel</button><button type="submit" class="btn btn-gold">Save</button>';form.appendChild(actions);backdrop.appendChild(form);document.body.appendChild(backdrop);
  const close=()=>backdrop.remove();head.querySelector('button').onclick=close;actions.querySelector('.cancel').onclick=close;backdrop.addEventListener('click',e=>{if(e.target===backdrop)close()});return {backdrop,form,close};
}
function tableMarkup(id,headers){return `<div class="table-wrap"><table><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody id="${id}"><tr><td class="loading-row" colspan="${headers.length}">Loading records…</td></tr></tbody></table></div>`;}
function stat(label,id,note=''){return `<div class="stat"><div class="stat-label">${esc(label)}</div><div class="stat-value" id="${id}">—</div><div class="stat-note">${esc(note)}</div></div>`;}
function canDo(moduleKey,action){const access=window.PSMAccess;return !!(access&&access.isLoaded()&&access.can(moduleKey,action));}
function actions(id,moduleKey){return `<td><div class="table-actions">${canDo(moduleKey,'edit')?`<button class="small-btn" data-edit="${esc(id)}">Edit</button>`:''}${canDo(moduleKey,'delete')?`<button class="small-btn delete" data-delete="${esc(id)}">Delete</button>`:''}</div></td>`;}
function setVisible(selector,allowed){document.querySelectorAll(selector).forEach(el=>{el.style.display=allowed?'':'none';});}
function applyModulePermissions(){
  setVisible('#page-operations .page-heading button',canDo('operations','create'));
  setVisible('#page-tenants .page-heading button',canDo('tenants','create'));
  setVisible('#page-leasing .page-heading button',canDo('leasing','create'));
  setVisible('#page-marketing .page-heading button',canDo('marketing','create'));
  setVisible('#page-events .page-heading button',canDo('events','create'));
  setVisible('#addEnquiry',canDo('enquiries','create'));
  setVisible('#exportEnquiries',canDo('enquiries','export'));
  setVisible('#exportReports,#exportTenantData,#exportEventData,#exportMarketingData,#exportOperationsData',canDo('reports','export'));
  setVisible('#tenantRows [data-action="edit-tenant"]',canDo('tenants','edit'));
  setVisible('#tenantRows [data-action="delete-tenant"]',canDo('tenants','delete'));
  setVisible('#eventRows [data-action="edit-event"]',canDo('events','edit'));
  setVisible('#eventRows [data-action="delete-event"]',canDo('events','delete'));
  setVisible('#leasingRows [data-action="edit-leasing"]',canDo('leasing','edit'));
  setVisible('#leasingRows [data-action="delete-leasing"]',canDo('leasing','delete'));
  const role=window.PSMAccess?.getRole();
  setVisible('#inviteStaff',role==='owner'||role==='manager');
}
function statusPill(s){const c=['Open','Active','Published','Approved','Resolved'].includes(s)?'':(['Draft','Pending','In Progress','Under Review'].includes(s)?'warning':'neutral');return `<span class="status-pill ${c}">${esc(s||'Not specified')}</span>`;}

function installOperations(){const p=$('page-operations');p.innerHTML=`<div class="page-heading"><div><div class="eyebrow">Property management</div><h1>Centre Operations</h1><div class="subtitle">Coordinate maintenance, incidents, cleaning, security and facilities.</div></div><button class="btn btn-gold" id="addOperation">+ Add record</button></div><div class="stats">${stat('TOTAL RECORDS','opTotal')}${stat('OPEN TASKS','opOpen')}${stat('HIGH / URGENT','opPriority')}${stat('INCIDENTS','opIncidents')}</div><div id="opMessage" class="module-message"></div><div class="page-tools"><input class="search" id="opSearch" placeholder="Search operations…"><button class="btn" id="opRefresh">↻ Refresh</button></div><div class="panel"><div class="panel-title">Operations register</div><p class="subtitle">Operational records saved to the management database.</p>${tableMarkup('opRows',['Type / Title','Location','Priority','Status','Due date','Actions'])}</div>`;
  $('addOperation').onclick=()=>openOperation();$('opRefresh').onclick=loadOperations;$('opSearch').oninput=renderOperations;
  $('opRows').onclick=async e=>{const b=e.target.closest('button');if(!b)return;const id=b.dataset.edit||b.dataset.delete;if(b.dataset.edit)openOperation(id);else if(b.dataset.delete&&canDo('operations','delete')&&confirm('Delete this operations record?')){const {error}=await supabase.from('operations_records').delete().eq('id',id);if(error)msg('opMessage',error.message,'error');else{msg('opMessage','Record deleted.','success');loadOperations();}}};
}
function openOperation(id){if(!canDo('operations',id?'edit':'create'))return;const r=operations.find(x=>x.id===id)||{};const m=makeModal('opModal',id?'Edit operations record':'Add operations record',[{name:'record_type',label:'Record type',type:'select',options:['Maintenance','Incident','Cleaning','Security','Facilities','Other'],value:r.record_type||'Maintenance'},{name:'title',label:'Title',required:true,maxLength:180,full:true},{name:'description',label:'Description',type:'textarea',full:true},{name:'location',label:'Location',maxLength:180},{name:'priority',label:'Priority',type:'select',options:['Low','Normal','High','Urgent'],value:r.priority||'Normal'},{name:'status',label:'Status',type:'select',options:['Open','In Progress','Completed','Cancelled'],value:r.status||'Open'},{name:'due_date',label:'Due date',type:'date'}],r);
 m.form.onsubmit=async e=>{e.preventDefault();if(!canDo('operations',id?'edit':'create'))return;const d=Object.fromEntries(new FormData(m.form));if(!d.title.trim())return;const payload={record_type:d.record_type,title:d.title.trim(),description:d.description.trim()||null,location:d.location.trim()||null,priority:d.priority,status:d.status,due_date:d.due_date||null};const result=id?await supabase.from('operations_records').update(payload).eq('id',id):await supabase.from('operations_records').insert(payload);if(result.error){msg('opMessage','Could not save record: '+result.error.message,'error');return;}m.close();msg('opMessage',id?'Record updated.':'Record added.','success');loadOperations();};}
async function loadOperations(){const {data,error}=await supabase.from('operations_records').select('*').order('created_at',{ascending:false});if(error){operations=[];msg('opMessage','Could not load operations: '+error.message,'error');}else operations=data||[];renderOperations();}
function renderOperations(){const body=$('opRows');if(!body)return;const q=($('opSearch')?.value||'').toLowerCase();const list=operations.filter(r=>[r.record_type,r.title,r.description,r.location,r.priority,r.status].some(v=>String(v||'').toLowerCase().includes(q)));body.innerHTML=list.length?list.map(r=>`<tr><td><strong class="record-name">${esc(r.record_type)} · ${esc(r.title)}</strong><div class="record-sub">${esc(r.description||'')}</div></td><td>${esc(r.location||'—')}</td><td>${statusPill(r.priority)}</td><td>${statusPill(r.status)}</td><td>${esc(r.due_date||'—')}</td>${actions(r.id,'operations')}</tr>`).join(''):`<tr><td colspan="6" class="loading-row">${operations.length?'No records match your search.':'No operational records yet.'}</td></tr>`;$('opTotal').textContent=operations.length;$('opOpen').textContent=operations.filter(r=>['open','in progress'].includes((r.status||'').toLowerCase())).length;$('opPriority').textContent=operations.filter(r=>['high','urgent'].includes((r.priority||'').toLowerCase())).length;$('opIncidents').textContent=operations.filter(r=>(r.record_type||'').toLowerCase()==='incident').length;}

function installMarketing(){const p=$('page-marketing');p.innerHTML=`<div class="page-heading"><div><div class="eyebrow">Brand & communications</div><h1>Marketing</h1><div class="subtitle">Create, schedule and publish mall promotions.</div></div><button class="btn btn-gold" id="addPromotion">+ Create campaign</button></div><div class="stats">${stat('TOTAL CAMPAIGNS','mkTotal')}${stat('CURRENTLY ACTIVE','mkActive')}${stat('DRAFTS','mkDrafts')}${stat('PUBLISHED','mkPublished')}</div><div id="mkMessage" class="module-message"></div><div class="page-tools"><input class="search" id="mkSearch" placeholder="Search campaigns…"><button class="btn" id="mkRefresh">↻ Refresh</button></div><div class="panel"><div class="panel-title">Campaign management</div>${tableMarkup('mkRows',['Campaign','Starts','Ends','Status','Actions'])}</div>`;
 $('addPromotion').onclick=()=>openPromotion();$('mkRefresh').onclick=loadPromotions;$('mkSearch').oninput=renderPromotions;$('mkRows').onclick=async e=>{const b=e.target.closest('button');if(!b)return;const id=b.dataset.edit||b.dataset.delete;if(b.dataset.edit)openPromotion(id);else if(b.dataset.delete&&canDo('marketing','delete')&&confirm('Delete this campaign?')){const {error}=await supabase.from('promotions').delete().eq('id',id);if(error)msg('mkMessage',error.message,'error');else{msg('mkMessage','Campaign deleted.','success');loadPromotions();}}};}
function openPromotion(id){if(!canDo('marketing',id?'edit':'create'))return;const r=promotions.find(x=>x.id===id)||{};const local=v=>{if(!v)return '';const d=new Date(v);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)};const m=makeModal('mkModal',id?'Edit campaign':'Create campaign',[{name:'title',label:'Campaign title',required:true,maxLength:180,full:true},{name:'description',label:'Description',type:'textarea',full:true},{name:'starts_at',label:'Starts at',type:'datetime-local',required:true,value:local(r.starts_at)},{name:'ends_at',label:'Ends at',type:'datetime-local',required:true,value:local(r.ends_at)},{name:'status',label:'Status',type:'select',options:['Draft','Published'],value:r.status||'Draft'}],r);m.form.onsubmit=async e=>{e.preventDefault();if(!canDo('marketing',id?'edit':'create'))return;const d=Object.fromEntries(new FormData(m.form));if(new Date(d.ends_at)<=new Date(d.starts_at)){alert('The end date must be later than the start date.');return;}const payload={title:d.title.trim(),description:d.description.trim()||null,starts_at:new Date(d.starts_at).toISOString(),ends_at:new Date(d.ends_at).toISOString(),status:d.status};const result=id?await supabase.from('promotions').update(payload).eq('id',id):await supabase.from('promotions').insert(payload);if(result.error){msg('mkMessage','Could not save campaign: '+result.error.message,'error');return;}m.close();msg('mkMessage',id?'Campaign updated.':'Campaign created.','success');loadPromotions();};}
async function loadPromotions(){const {data,error}=await supabase.from('promotions').select('*').order('starts_at',{ascending:false});if(error){promotions=[];msg('mkMessage','Could not load campaigns: '+error.message,'error');}else promotions=data||[];renderPromotions();}
function renderPromotions(){const body=$('mkRows');if(!body)return;const q=($('mkSearch')?.value||'').toLowerCase(),list=promotions.filter(r=>[r.title,r.description,r.status].some(v=>String(v||'').toLowerCase().includes(q)));body.innerHTML=list.length?list.map(r=>`<tr><td><strong class="record-name">${esc(r.title)}</strong><div class="record-sub">${esc(r.description||'')}</div></td><td>${fmt(r.starts_at)}</td><td>${fmt(r.ends_at)}</td><td>${statusPill(r.status)}</td>${actions(r.id,'marketing')}</tr>`).join(''):`<tr><td colspan="5" class="loading-row">${promotions.length?'No campaigns match your search.':'No campaigns created yet.'}</td></tr>`;const now=Date.now();$('mkTotal').textContent=promotions.length;$('mkActive').textContent=promotions.filter(r=>r.status==='Published'&&new Date(r.starts_at)<=now&&new Date(r.ends_at)>=now).length;$('mkDrafts').textContent=promotions.filter(r=>r.status==='Draft').length;$('mkPublished').textContent=promotions.filter(r=>r.status==='Published').length;}

function installEnquiries(){const p=$('page-enquiries');p.innerHTML=`<div class="page-heading"><div><div class="eyebrow">Customer relations</div><h1>Customer Enquiries</h1><div class="subtitle">Record, track and resolve customer questions and feedback.</div></div><div><button class="btn" id="exportEnquiries">Export enquiries ↓</button> <button class="btn btn-gold" id="addEnquiry">+ Add enquiry</button></div></div><div class="stats">${stat('TOTAL ENQUIRIES','enTotal')}${stat('OPEN','enOpen')}${stat('IN PROGRESS','enProgress')}${stat('RESOLVED','enResolved')}</div><div id="enMessage" class="module-message"></div><div class="page-tools"><input class="search" id="enSearch" placeholder="Search enquiries…"><button class="btn" id="enRefresh">↻ Refresh</button></div><div class="panel"><div class="panel-title">Enquiry inbox</div>${tableMarkup('enRows',['Customer','Subject / Message','Received','Status','Actions'])}</div><p class="subtitle" style="margin-top:10px">This inbox currently supports enquiries entered by authorised management. Public website submissions require a separate secure contact-form connection.</p>`;
 $('addEnquiry').onclick=()=>openEnquiry();$('exportEnquiries').onclick=()=>csvDownload('psm-customer-enquiries.csv',[['Customer','Email','Phone','Subject','Message','Status','Management notes','Created'],...enquiries.map(r=>[r.customer_name,r.email,r.phone,r.subject,r.message,r.status,r.management_notes,r.created_at])]);$('enRefresh').onclick=loadEnquiries;$('enSearch').oninput=renderEnquiries;$('enRows').onclick=async e=>{const b=e.target.closest('button');if(!b)return;const id=b.dataset.edit||b.dataset.delete;if(b.dataset.edit)openEnquiry(id);else if(b.dataset.delete&&canDo('enquiries','delete')&&confirm('Delete this enquiry?')){const {error}=await supabase.from('customer_enquiries').delete().eq('id',id);if(error)msg('enMessage',error.message,'error');else{msg('enMessage','Enquiry deleted.','success');loadEnquiries();}}};}
function openEnquiry(id){if(!canDo('enquiries',id?'edit':'create'))return;const r=enquiries.find(x=>x.id===id)||{};const m=makeModal('enModal',id?'Update enquiry':'Add customer enquiry',[{name:'customer_name',label:'Customer name',required:true,maxLength:150},{name:'email',label:'Email',type:'email',maxLength:200},{name:'phone',label:'Phone',maxLength:50},{name:'subject',label:'Subject',required:true,maxLength:180,full:true},{name:'message',label:'Message',type:'textarea',required:true,full:true},{name:'status',label:'Status',type:'select',options:['Open','In Progress','Resolved'],value:r.status||'Open'},{name:'management_notes',label:'Management notes',type:'textarea',full:true}],r);m.form.onsubmit=async e=>{e.preventDefault();if(!canDo('enquiries',id?'edit':'create'))return;const d=Object.fromEntries(new FormData(m.form));const payload={customer_name:d.customer_name.trim(),email:d.email.trim()||null,phone:d.phone.trim()||null,subject:d.subject.trim(),message:d.message.trim(),status:d.status,management_notes:d.management_notes.trim()||null};const result=id?await supabase.from('customer_enquiries').update(payload).eq('id',id):await supabase.from('customer_enquiries').insert(payload);if(result.error){msg('enMessage','Could not save enquiry: '+result.error.message,'error');return;}m.close();msg('enMessage',id?'Enquiry updated.':'Enquiry added.','success');loadEnquiries();};}
async function loadEnquiries(){const {data,error}=await supabase.from('customer_enquiries').select('*').order('created_at',{ascending:false});if(error){enquiries=[];msg('enMessage','Could not load enquiries: '+error.message,'error');}else enquiries=data||[];renderEnquiries();}
function renderEnquiries(){const body=$('enRows');if(!body)return;const q=($('enSearch')?.value||'').toLowerCase(),list=enquiries.filter(r=>[r.customer_name,r.email,r.phone,r.subject,r.message,r.status].some(v=>String(v||'').toLowerCase().includes(q)));body.innerHTML=list.length?list.map(r=>`<tr><td><strong class="record-name">${esc(r.customer_name)}</strong><div class="record-sub">${esc(r.email||r.phone||'')}</div></td><td><strong>${esc(r.subject)}</strong><div class="record-sub">${esc(r.message)}</div></td><td>${fmt(r.created_at)}</td><td>${statusPill(r.status)}</td>${actions(r.id,'enquiries')}</tr>`).join(''):`<tr><td colspan="5" class="loading-row">${enquiries.length?'No enquiries match your search.':'No enquiries recorded yet.'}</td></tr>`;$('enTotal').textContent=enquiries.length;$('enOpen').textContent=enquiries.filter(r=>r.status==='Open').length;$('enProgress').textContent=enquiries.filter(r=>r.status==='In Progress').length;$('enResolved').textContent=enquiries.filter(r=>r.status==='Resolved').length;}

function installReports(){const p=$('page-reports');p.innerHTML=`<div class="page-heading"><div><div class="eyebrow">Business intelligence</div><h1>Reports</h1><div class="subtitle">Management reporting based on connected dashboard records.</div></div><button class="btn btn-gold" id="exportReports">Export reports ↓</button></div><div id="reportMessage" class="module-message"></div><div class="stats">${stat('TENANTS','rpTenants')}${stat('LEASING APPLICATIONS','rpLeasing')}${stat('OPERATIONS RECORDS','rpOperations')}${stat('CUSTOMER ENQUIRIES','rpEnquiries')}</div><div class="grid-main"><div class="panel"><div class="panel-title">Centre management summary</div><div id="reportSummary"></div></div><div class="panel"><div class="panel-title">Available exports</div><p class="subtitle">The export contains current records loaded from Supabase.</p><button class="btn" id="exportTenantData">Export tenant directory</button><br><br><button class="btn" id="exportEventData">Export events calendar</button><br><br><button class="btn" id="exportMarketingData">Export campaigns</button><br><br><button class="btn" id="exportOperationsData">Export operations register</button></div></div>`;
 $('exportReports').onclick=exportSummary;$('exportTenantData').onclick=()=>csvDownload('psm-tenants.csv',[['Business','Category','Unit','Contact','Email','Phone','Lease status'],...tenants.map(r=>[r.business_name,r.category,r.unit_number,r.contact_person,r.email,r.phone,r.lease_status])]);$('exportEventData').onclick=()=>csvDownload('psm-events.csv',[['Title','Description','Location','Starts','Ends','Status'],...events.map(r=>[r.title,r.description,r.location,r.starts_at,r.ends_at,r.status])]);$('exportMarketingData').onclick=()=>csvDownload('psm-campaigns.csv',[['Title','Description','Starts','Ends','Status'],...promotions.map(r=>[r.title,r.description,r.starts_at,r.ends_at,r.status])]);$('exportOperationsData').onclick=()=>csvDownload('psm-operations.csv',[['Type','Title','Description','Location','Priority','Status','Due date'],...operations.map(r=>[r.record_type,r.title,r.description,r.location,r.priority,r.status,r.due_date])]);}
function exportSummary(){const rows=[['PORT SHEPSTONE MALL — MANAGEMENT SUMMARY'],['Generated',new Date().toISOString()],[],['Module','Total records','Key indicator'],['Tenants',tenants.length,tenants.filter(x=>(x.lease_status||'').toLowerCase()==='active').length+' active'],['Leasing applications',leasing.length,leasing.filter(x=>x.status==='Pending').length+' pending'],['Events',events.length,events.filter(x=>x.status==='Published').length+' published'],['Marketing campaigns',promotions.length,promotions.filter(x=>x.status==='Published').length+' published'],['Operations records',operations.length,operations.filter(x=>['Open','In Progress'].includes(x.status)).length+' open/in progress'],['Customer enquiries',enquiries.length,enquiries.filter(x=>x.status==='Open').length+' open']];csvDownload('psm-management-summary.csv',rows);msg('reportMessage','Management summary exported.','success');}
function renderReports(){if(!$('reportSummary'))return;$('rpTenants').textContent=tenants.length;$('rpLeasing').textContent=leasing.length;$('rpOperations').textContent=operations.length;$('rpEnquiries').textContent=enquiries.length;$('reportSummary').innerHTML=[['Active tenants',tenants.filter(x=>(x.lease_status||'').toLowerCase()==='active').length],['Pending leasing applications',leasing.filter(x=>x.status==='Pending').length],['Upcoming events',events.filter(x=>x.starts_at&&new Date(x.starts_at)>=new Date()).length],['Published campaigns',promotions.filter(x=>x.status==='Published').length],['Open operations',operations.filter(x=>['Open','In Progress'].includes(x.status)).length],['Unresolved enquiries',enquiries.filter(x=>x.status!=='Resolved').length]].map(([k,v])=>`<div class="info-row"><span>${esc(k)}</span><strong>${v}</strong></div>`).join('');}


const PERMISSION_MODULES = [
  ['overview','Dashboard'],
  ['operations','Centre Operations'],
  ['tenants','Tenant Directory'],
  ['leasing','Leasing'],
  ['marketing','Marketing'],
  ['events','Events & Activities'],
  ['enquiries','Customer Enquiries'],
  ['reports','Reports']
];

const PERMISSION_ACTIONS = [
  ['view','View'],
  ['create','Create'],
  ['edit','Edit'],
  ['delete','Delete'],
  ['export','Export']
];

function installStaff(){
  const p=$('page-staff');
  if(!p)return;
  const isOwner=currentRole==='owner';

  p.innerHTML=`
    <div class="page-heading">
      <div>
        <div class="eyebrow">Access administration</div>
        <h1>Staff & Permissions</h1>
        <div class="subtitle">Review authorised users and manage access.</div>
      </div>
      <button class="btn btn-gold" id="inviteStaff">+ Invite staff</button>
    </div>

    <div id="staffMessage" class="module-message"></div>

    <div class="stats">
      ${stat('REGISTERED USERS','stTotal')}
      ${stat('OWNERS','stOwners')}
      ${stat('MANAGERS','stManagers')}
      ${stat('STAFF','stStaff')}
    </div>

    <div class="panel">
      <div class="panel-title">Staff access register</div>
      ${tableMarkup('staffRows',['Name','Access level','Account ID',...(isOwner?['Actions']:[])])}
    </div>

    ${isOwner ? `
    <div class="panel" style="margin-top:18px">
      <div class="panel-title">Staff permission assignment</div>
      <p class="subtitle">
        Select a staff member and assign individual module permissions.
      </p>

      <div class="form-field" style="margin:15px 0">
        <label for="permissionStaffSelect">Select staff member</label>
        <select id="permissionStaffSelect">
          <option value="">Choose a staff member</option>
        </select>
      </div>

      <div id="permissionEditor">
        <p class="subtitle">Select a staff member to manage permissions.</p>
      </div>

      <button class="btn btn-gold" id="saveStaffPermissions" disabled>
        Save permissions
      </button>
    </div>
    ` : `
    <div class="panel" style="margin-top:18px">
      <p class="subtitle">
        Permission assignments are restricted to the mall owner.
      </p>
    </div>
    `}

    <p class="subtitle" style="margin-top:10px">
      Invitations are sent through a secure Supabase Edge Function.
      The service-role key is never stored in this dashboard.
    </p>
  `;

  $('inviteStaff').onclick=openInvite;

  if(isOwner){
    $('permissionStaffSelect').onchange=loadStaffPermissions;
    $('saveStaffPermissions').onclick=saveStaffPermissions;
  }
}

async function loadStaff(){
  const {data,error}=await supabase
    .from('profiles')
    .select('id,full_name,role')
    .order('full_name',{ascending:true});

  if(error){
    staff=[];
    msg('staffMessage','Could not load staff: '+error.message,'error');
  }else{
    staff=data||[];
  }

  const body=$('staffRows');
  if(!body)return;

  body.innerHTML=staff.length
    ? staff.map(r=>`
      <tr>
        <td><strong class="record-name">${esc(r.full_name||'Unnamed user')}</strong></td>
        <td>${statusPill(r.role||'staff')}</td>
        <td><span class="record-sub">${esc(r.id)}</span></td>
        ${currentRole==='owner' ? `<td><button class="btn btn-danger" type="button" data-remove-staff="${esc(r.id)}" ${r.role==='owner'?'disabled title="Owner accounts are protected"':''}>Remove</button></td>` : ''}
      </tr>
    `).join('')
    : `<tr><td colspan="3" class="loading-row">No staff profiles found.</td></tr>`;

  if(currentRole==='owner'){
    body.querySelectorAll('[data-remove-staff]').forEach(button=>{
      button.addEventListener('click',()=>removeStaff(button.dataset.removeStaff,button));
    });
  }

  $('stTotal').textContent=staff.length;
  $('stOwners').textContent=staff.filter(x=>x.role==='owner').length;
  $('stManagers').textContent=staff.filter(x=>x.role==='manager').length;
  $('stStaff').textContent=staff.filter(x=>x.role==='staff').length;

  if(currentRole==='owner'){
    const select=$('permissionStaffSelect');
    const previous=select.value;

    select.innerHTML=
      '<option value="">Choose a staff member</option>'+
      staff.filter(x=>x.role==='staff').map(x=>
        `<option value="${esc(x.id)}">${esc(x.full_name||'Unnamed user')}</option>`
      ).join('');

    if(staff.some(x=>x.id===previous&&x.role==='staff')){
      select.value=previous;
      await loadStaffPermissions();
    }
  }
}

async function loadStaffPermissions(){
  if(currentRole!=='owner')return;

  const userId=$('permissionStaffSelect')?.value;
  const editor=$('permissionEditor');
  const saveButton=$('saveStaffPermissions');

  if(!userId){
    editor.innerHTML='<p class="subtitle">Select a staff member to manage permissions.</p>';
    saveButton.disabled=true;
    return;
  }

  saveButton.disabled=true;
  editor.textContent='Loading permissions...';

  const {data,error}=await supabase
    .from('user_module_permissions')
    .select('module_key,can_view,can_create,can_edit,can_delete,can_export')
    .eq('user_id',userId);

  if(error){
    editor.textContent='Could not load permissions: '+error.message;
    return;
  }

  const records=data||[];

  editor.innerHTML=`
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Module</th>
            ${PERMISSION_ACTIONS.map(a=>`<th>${a[1]}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${PERMISSION_MODULES.map(([key,label])=>{
            const record=records.find(r=>r.module_key===key)||{};
            return `
              <tr>
                <td><strong>${label}</strong></td>
                ${PERMISSION_ACTIONS.map(([action])=>{
                  const column='can_'+action;
                  return `
                    <td>
                      <input
                        type="checkbox"
                        data-module="${key}"
                        data-action="${action}"
                        ${record[column]===true?'checked':''}
                        aria-label="${label} ${action}"
                      >
                    </td>
                  `;
                }).join('')}
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;

  saveButton.disabled=false;
}

async function saveStaffPermissions(){
  if(currentRole!=='owner'){
    msg('staffMessage','Only the owner can assign permissions.','error');
    return;
  }

  const userId=$('permissionStaffSelect')?.value;
  if(!userId)return;

  const button=$('saveStaffPermissions');
  button.disabled=true;
  button.textContent='Saving...';

  const rows=PERMISSION_MODULES.map(([module])=>{
    const row={
      user_id:userId,
      module_key:module,
      updated_at:new Date().toISOString()
    };

    for(const [action] of PERMISSION_ACTIONS){
      row['can_'+action]=
        $('permissionEditor').querySelector(
          `input[data-module="${module}"][data-action="${action}"]`
        )?.checked===true;
    }

    return row;
  });

  const {error}=await supabase
    .from('user_module_permissions')
    .upsert(rows,{onConflict:'user_id,module_key'});

  button.disabled=false;
  button.textContent='Save permissions';

  if(error){
    msg('staffMessage','Could not save permissions: '+error.message,'error');
    return;
  }

  msg('staffMessage','Staff permissions saved successfully.','success');

  if(window.PSMAccess){
    await window.PSMAccess.refresh();
  }

  await loadStaffPermissions();
}


/* UPDATED: Immediate staff removal and dashboard refresh */
async function removeStaff(userId, button){
  if(currentRole!=='owner'){
    msg('staffMessage','Only the mall owner can remove staff accounts.','error');
    return;
  }

  const target=staff.find(person=>person.id===userId);
  if(!target){
    msg('staffMessage','That staff account could not be found. Refresh the register and try again.','error');
    return;
  }

  if(target.role==='owner'){
    msg('staffMessage','Owner accounts are protected and cannot be removed here.','error');
    return;
  }

  if(userId===currentUser?.id){
    msg('staffMessage','You cannot remove your own account from this screen.','error');
    return;
  }

  const name=target.full_name||'this staff member';

  if(!window.confirm(`Remove ${name} from the mall management system? Their dashboard login will be revoked. This cannot be undone here.`))return;

  button.disabled=true;
  button.textContent='Removing...';

  const {data:sessionData,error:sessionError}=await supabase.auth.getSession();
  const token=sessionData?.session?.access_token;

  if(sessionError||!token){
    button.disabled=false;
    button.textContent='Remove';
    msg('staffMessage','Your login session is missing or expired. Please log in again.','error');
    return;
  }

  const {data,error}=await supabase.functions.invoke('remove-staff',{
    body:{user_id:userId},
    headers:{Authorization:`Bearer ${token}`}
  });

  if(error||data?.success!==true){
    button.disabled=false;
    button.textContent='Remove';

    const detail=data?.error||error?.message||'The server did not confirm staff removal.';

    msg('staffMessage','Could not remove staff: '+detail,'error');
    return;
  }

  /* Remove the person from the local staff list immediately. */
  staff=staff.filter(person=>person.id!==userId);

  /* Remove the visible table row immediately. */
  const row=button.closest('tr');
  if(row)row.remove();

  /* Update the dashboard statistics immediately. */
  $('stTotal').textContent=staff.length;
  $('stOwners').textContent=staff.filter(x=>x.role==='owner').length;
  $('stManagers').textContent=staff.filter(x=>x.role==='manager').length;
  $('stStaff').textContent=staff.filter(x=>x.role==='staff').length;

  /* Clear the permission editor if the removed member was selected. */
  const select=$('permissionStaffSelect');

  if(select&&select.value===userId){
    select.value='';
    $('permissionEditor').innerHTML=
      '<p class="subtitle">Select a staff member to manage permissions.</p>';

    $('saveStaffPermissions').disabled=true;
  }

  /* Rebuild the permission dropdown without the removed member. */
  if(select){
    select.innerHTML=
      '<option value="">Choose a staff member</option>'+
      staff.filter(x=>x.role==='staff').map(x=>
        `<option value="${esc(x.id)}">${esc(x.full_name||'Unnamed user')}</option>`
      ).join('');
  }

  msg(
    'staffMessage',
    `${name} has been removed and their login access revoked.`,
    'success'
  );

  /* Reconfirm the displayed staff list against Supabase. */
  await loadStaff();
}

function openInvite(){
  if(!['owner','manager'].includes(currentRole)){msg('staffMessage','You do not have permission to invite staff.','error');return;}
  const allowed = currentRole === 'owner'
    ? ['staff','manager']
    : ['staff'];

  const m = makeModal('staffModal','Invite a team member',[
    {name:'full_name',label:'Full name',required:true,maxLength:150,full:true},
    {name:'email',label:'Email address',type:'email',required:true,maxLength:200,full:true},
    {name:'role',label:'Access level',type:'select',options:allowed,value:'staff'}
  ]);

  m.form.onsubmit = async (e) => {
    e.preventDefault();

    const d = Object.fromEntries(new FormData(m.form));

    const {data: authData, error: authError} =
      await supabase.auth.getSession();

    const session = authData?.session;

    if (authError || !session?.access_token) {
      msg('staffMessage','Your login session is missing or expired. Please log in again.','error');
      return;
    }

    const {data, error} = await supabase.functions.invoke('invite-staff',{
      body:{
        full_name:d.full_name.trim(),
        email:d.email.trim(),
        role:d.role
      },
      headers:{
        Authorization:`Bearer ${session.access_token}`
      }
    });

    if (error) {
      let detail = error.message || 'Unknown function error.';

      if (error.context && typeof error.context.clone === 'function') {
        const response = error.context;
        const raw = await response.clone().text();

        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            detail = parsed.error || parsed.message || raw;
          } catch {
            detail = raw;
          }
        }

        detail = `HTTP ${response.status}: ${detail}`;
      }

      msg('staffMessage','Invitation failed: '+detail,'error');
      return;
    }

    if (data?.success !== true) {
      msg('staffMessage',data?.error || 'The invitation was not confirmed by the server.','error');
      return;
    }

    m.close();
    msg('staffMessage','Staff invitation sent successfully. Check the recipient email.','success');
    loadStaff();
  };
}

function syncRoleFromAccess(){
  const access=window.PSMAccess;
  if(!access||!access.isLoaded())throw new Error('Dashboard permissions are not ready.');
  const previous=currentRole;
  currentRole=access.getRole()||'staff';
  currentUser=access.getUser()||null;
  return previous!==currentRole;
}

async function loadReportSourceData(){
  const results=await Promise.all([
    supabase.from('tenants').select('id,business_name,category,unit_number,contact_person,email,phone,lease_status'),
    supabase.from('leasing_applications').select('id,applicant_name,business_name,status,created_at'),
    supabase.from('events').select('id,title,description,location,starts_at,ends_at,status')
  ]);

  tenants=results[0].data||[];
  leasing=results[1].data||[];
  events=results[2].data||[];

  if(results.some(r=>r.error)){
    msg('reportMessage','Some report data could not be loaded. Check the relevant module connection before relying on the summary.','error');
  }
}

async function loadAllNew(){
  if(syncRoleFromAccess())installStaff();

  await Promise.all([
    loadOperations(),
    loadPromotions(),
    loadEnquiries(),
    loadStaff(),
    loadReportSourceData()
  ]);

  renderReports();
  applyModulePermissions();
}

if(!window.PSMAccess||!window.PSMAccess.isLoaded()){
  throw new Error('PSM access control must finish loading before management modules start.');
}

syncRoleFromAccess();
installOperations();
installMarketing();
installEnquiries();
installReports();
installStaff();

const originalRefresh=window.refreshAllData;

window.refreshAllData=async function(){
  if(originalRefresh)await originalRefresh();
  await loadAllNew();
};

window.PSMModules={
  refresh:loadAllNew,
  applyPermissions:applyModulePermissions
};

window.addEventListener('hashchange',()=>{
  const page=location.hash.slice(1);
  if(page==='reports')renderReports();
});
