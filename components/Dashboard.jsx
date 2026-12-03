/**
 * components/Dashboard.jsx — 브랜드 공용 메인 대시보드
 * 이 파일 하나만 고치면 삼대오백/엠엑시브 양쪽에 모두 반영됩니다.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';
import { extractProduct, normalizeProduct, campaignOrder } from '../lib/brands';

function fmtDate(d) {
  const dt = new Date(d);
  return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`;
}
function getPresetRange(preset) {
  const now = new Date(), yest = new Date(now-86400000);
  const dow = now.getDay(), dm = dow===0?6:dow-1;
  const thisMon = new Date(now-dm*86400000);
  const lastSun = new Date(thisMon-86400000), lastMon = new Date(lastSun-6*86400000);
  switch(preset) {
    case 'today': return [fmtDate(now),fmtDate(now)];
    case 'yesterday': return [fmtDate(yest),fmtDate(yest)];
    case 'thisWeek': return [fmtDate(thisMon),fmtDate(now)];
    case 'lastWeek': return [fmtDate(lastMon),fmtDate(lastSun)];
    case 'lastLastWeek': {
      const llSun = new Date(lastMon - 86400000);
      const llMon = new Date(llSun - 6 * 86400000);
      return [fmtDate(llMon), fmtDate(llSun)];
    }
    case 'last7': return [fmtDate(new Date(now-7*86400000)),fmtDate(yest)];
    case 'last14': return [fmtDate(new Date(now-14*86400000)),fmtDate(yest)];
    case 'last30': return [fmtDate(new Date(now-30*86400000)),fmtDate(yest)];
    case 'thisMonth': return [fmtDate(new Date(now.getFullYear(),now.getMonth(),1)),fmtDate(yest)];
    case 'lastMonth': return [fmtDate(new Date(now.getFullYear(),now.getMonth()-1,1)),fmtDate(new Date(now.getFullYear(),now.getMonth(),0))];
    default: return [fmtDate(new Date(now-7*86400000)),fmtDate(yest)];
  }
}
function getPrevRange(s,e) {
  const sd=new Date(s),ed=new Date(e),days=Math.ceil((ed-sd)/86400000)+1;
  const pe=new Date(sd-86400000),ps=new Date(pe-(days-1)*86400000);
  return [fmtDate(ps),fmtDate(pe)];
}
// 비교 기간: 'prev' = 바로 앞 같은 일수 / 'yoy' = 전년 같은 기간
function shiftYear(s) {
  const [y, m, d] = s.split('-').map(Number);
  const last = new Date(Date.UTC(y - 1, m, 0)).getUTCDate(); // 2/29 → 2/28
  return `${y - 1}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
function getCompareRange(s, e, mode) {
  return mode === 'yoy' ? [shiftYear(s), shiftYear(e)] : getPrevRange(s, e);
}
function sortByCampaign(arr) {
  return [...arr].sort((a, b) => {
    const ca = campaignOrder(a.campaignName || a.name);
    const cb = campaignOrder(b.campaignName || b.name);
    return ca !== cb ? ca - cb : (a.name||'').localeCompare(b.name||'', 'ko');
  });
}
const krw = n => n?'₩'+Math.round(n).toLocaleString('ko-KR'):'₩0';
const num = n => n?Number(n).toLocaleString('ko-KR'):'0';
const ctr = (c,i) => i>0?(c/i*100).toFixed(2)+'%':'0%';
function roasCls(r) {
  if(r>=300) return 'text-blue-600 font-bold';
  if(r>=150) return 'text-amber-500 font-semibold';
  if(r>0) return 'text-rose-500 font-semibold';
  return 'text-gray-400';
}

function DeltaBadge({curr,prev,type='pct'}) {
  if(prev==null||prev===0) return null;
  const diff=curr-prev, up=diff>=0;
  const color=up?'text-emerald-600':'text-rose-500';
  const arrow=up?'▲':'▼';
  if(type==='currency') {
    return <span className={`text-sm ml-1 ${color}`}>{arrow}₩{Math.round(Math.abs(diff)).toLocaleString('ko-KR')}</span>;
  }
  if(type==='number') {
    return <span className={`text-sm ml-1 ${color}`}>{arrow}{Math.abs(diff).toLocaleString('ko-KR')}</span>;
  }
  const p=((curr-prev)/prev)*100;
  return <span className={`text-sm ml-1 ${color}`}>{arrow}{Math.abs(p).toFixed(1)}%</span>;
}

function SmallDelta({curr,prev,type='pct'}) {
  if(prev==null||prev===0||curr==null) return null;
  const diff=curr-prev, up=diff>=0;
  const color=up?'text-emerald-500':'text-rose-400';
  const arrow=up?'▲':'▼';
  if(type==='currency') {
    return <p className={`text-xs mt-0.5 ${color}`}>{arrow}₩{Math.round(Math.abs(diff)).toLocaleString('ko-KR')}</p>;
  }
  if(type==='number') {
    return <p className={`text-xs mt-0.5 ${color}`}>{arrow}{Math.abs(diff).toLocaleString('ko-KR')}</p>;
  }
  const p=((curr-prev)/prev)*100;
  return <p className={`text-xs mt-0.5 ${color}`}>{arrow}{Math.abs(p).toFixed(1)}%</p>;
}

function groupByProduct(rows, brand) {
  const map={};
  rows.forEach(r=>{
    const prod=normalizeProduct(extractProduct(r.name), brand),key=`${r.campaignName}||${prod}`;
    if(!map[key]) map[key]={id:key,campaignName:r.campaignName,product:prod,spend:0,revenue:0,reach:0,impressions:0,clicks:0,dailyBudget:0,count:0,adsetNames:[]};
    map[key].spend+=r.spend;map[key].revenue+=r.revenue;map[key].reach+=r.reach;
    map[key].impressions+=r.impressions;map[key].clicks+=r.clicks;map[key].dailyBudget+=r.dailyBudget||0;map[key].count++;
    if(r.name&&!map[key].adsetNames.includes(r.name)) map[key].adsetNames.push(r.name);
  });
  return Object.values(map)
    .map(g=>({...g,roas:g.spend>0?Math.round(g.revenue/g.spend*1000)/10:0}))
    .sort((a,b)=>campaignOrder(a.campaignName)-campaignOrder(b.campaignName));
}
function sumRows(arr) {
  return arr.reduce((a,d)=>({spend:a.spend+d.spend,revenue:a.revenue+d.revenue,reach:a.reach+d.reach,impressions:a.impressions+d.impressions,clicks:a.clicks+d.clicks}),{spend:0,revenue:0,reach:0,impressions:0,clicks:0});
}
function Spinner({sm}) {
  return <svg className={`${sm?'w-4 h-4':'w-6 h-6'} animate-spin text-blue-500`} fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z"/></svg>;
}

function Card({label,value,curr,prev,isRoas,roasVal,loading,accent,sub,deltaType='pct',brand}) {
  return (
    <div className={`rounded-2xl border p-5 shadow-sm ${accent?'border-transparent':'bg-white border-gray-200'}`}
      style={accent?{background:brand.colorSoft,borderColor:brand.color+'33'}:{}}>
      <p className="text-sm font-semibold mb-2" style={accent?{color:brand.color}:{color:'#9CA3AF'}}>{label}</p>
      {loading?<div className="h-8 bg-gray-100 rounded animate-pulse w-28"/>
        :<>
          <div className="flex items-baseline flex-wrap gap-1">
            <span className={`text-2xl font-bold ${isRoas?roasCls(roasVal):'text-gray-900'}`}
              style={!isRoas&&accent?{color:brand.color}:{}}>{value}</span>
            {prev!==undefined&&<DeltaBadge curr={curr} prev={prev} type={deltaType}/>}
          </div>
          {sub&&<p className="text-xs text-gray-400 mt-1">{sub}</p>}
        </>
      }
    </div>
  );
}
function SectionLabel({children}) {
  return (
    <div className="flex items-center gap-3 mb-3">
      <span className="text-xs font-bold text-gray-400 uppercase tracking-widest whitespace-nowrap">{children}</span>
      <div className="flex-1 h-px bg-gray-200"/>
    </div>
  );
}

function MultiAdsetSelect({options,selected,onChange}) {
  const [open,setOpen]=useState(false);
  const ref=useRef(null);
  useEffect(()=>{
    const h=e=>{if(ref.current&&!ref.current.contains(e.target))setOpen(false);};
    document.addEventListener('mousedown',h);return()=>document.removeEventListener('mousedown',h);
  },[]);
  const toggle=v=>onChange(selected.includes(v)?selected.filter(x=>x!==v):[...selected,v]);
  const label=selected.length===0?'전체 광고세트':selected.length===1?selected[0]:`${selected.length}개 선택됨`;
  return (
    <div className="relative" ref={ref}>
      <button onClick={()=>setOpen(!open)}
        className="flex items-center gap-2 border border-gray-200 rounded-xl px-3 py-2 text-sm text-gray-600 bg-white font-medium hover:border-blue-300 transition-colors min-w-[160px] max-w-[240px]">
        <span className="truncate flex-1 text-left">{label}</span>
        <svg className={`w-4 h-4 text-gray-400 shrink-0 transition-transform ${open?'rotate-180':''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7"/></svg>
      </button>
      {open&&(
        <div className="absolute top-full left-0 mt-1 z-50 bg-white border border-gray-200 rounded-xl shadow-xl min-w-[260px] max-h-72 overflow-y-auto">
          <div className="p-2 border-b border-gray-100">
            <button onClick={()=>onChange([])} className="w-full text-left px-3 py-1.5 text-sm text-blue-500 font-semibold hover:bg-blue-50 rounded-lg">전체 선택 해제</button>
          </div>
          {options.map(o=>(
            <label key={o} className="flex items-center gap-3 px-3 py-2.5 hover:bg-gray-50 cursor-pointer">
              <input type="checkbox" checked={selected.includes(o)} onChange={()=>toggle(o)} className="rounded text-blue-500"/>
              <span className="text-sm text-gray-700 truncate">{o}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

function InsightPanel({data,level,dateRange,brand}) {
  const [insights,setInsights]=useState(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const generate=async()=>{
    if(!data.length) return;
    setLoading(true);setError('');setInsights(null);
    try {
      const r=await fetch('/api/insights',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data,level,dateRange})});
      const j=await r.json();
      if(j.error) throw new Error(j.error);
      setInsights(j.insights);
    } catch(e){setError(e.message);} finally{setLoading(false);}
  };
  const typeStyle={summary:'bg-blue-50 border-blue-200',top:'bg-emerald-50 border-emerald-200',warning:'bg-amber-50 border-amber-200',action:'bg-purple-50 border-purple-200'};
  const itemStyle={summary:'text-blue-800',top:'text-emerald-800',warning:'text-amber-800',action:'text-purple-800'};
  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
        <div className="flex items-center gap-2">
          <span className="text-xl">📈</span>
          <div>
            <p className="font-bold text-gray-900">자동 인사이트</p>
            <p className="text-xs text-gray-400">현재 {level==='campaign'?'캠페인':level==='adset'?'광고세트':'소재'} 데이터 규칙 기반 분석 · 무료</p>
          </div>
        </div>
        <button onClick={generate} disabled={loading||!data.length}
          className="flex items-center gap-2 px-4 py-2 text-white text-sm font-bold rounded-xl disabled:opacity-60 transition-colors"
          style={{background:brand.color}}>
          {loading?<><Spinner sm/><span>분석 중…</span></>:<>✨ 인사이트 분석</>}
        </button>
      </div>
      <div className="px-6 py-5 min-h-[80px]">
        {error&&<p className="text-sm text-red-500">⚠️ {error}</p>}
        {!insights&&!loading&&!error&&<p className="text-sm text-gray-400 italic">버튼을 클릭하면 현재 데이터를 분석해 인사이트를 제공합니다. 완전 무료예요!</p>}
        {insights&&(
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {insights.map((block,i)=>(
              <div key={i} className={`rounded-xl border p-4 ${typeStyle[block.type]||'bg-gray-50 border-gray-200'}`}>
                <p className="font-bold text-gray-900 mb-2 text-sm">{block.title}</p>
                <ul className="space-y-1.5">{block.items.map((item,j)=><li key={j} className={`text-sm leading-relaxed ${itemStyle[block.type]||'text-gray-700'}`}>{item}</li>)}</ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function exportToCSV(data,tab,dateRange,brand) {
  const headers={campaign:['캠페인명','광고비','매출액','ROAS(%)','도달','노출','클릭','CTR(%)'],adset:['광고세트명','캠페인','일예산','광고비','매출액','ROAS(%)','도달','노출','클릭','CTR(%)'],ad:['소재명','광고세트','캠페인','광고비','매출액','ROAS(%)','도달','노출','클릭','CTR(%)']};
  const rows=data.map(d=>{
    const c=d.impressions>0?(d.clicks/d.impressions*100).toFixed(2):'0';
    if(tab==='campaign') return [d.name,d.spend,d.revenue,d.roas,d.reach,d.impressions,d.clicks,c];
    if(tab==='adset') return [d.name,d.campaignName,d.dailyBudget||0,d.spend,d.revenue,d.roas,d.reach,d.impressions,d.clicks,c];
    return [d.name,d.adsetName||'',d.campaignName,d.spend,d.revenue,d.roas,d.reach,d.impressions,d.clicks,c];
  });
  const csv=[headers[tab],...rows].map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob=new Blob(['﻿'+csv],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;
  a.download=`${brand.name}_광고리포트_${dateRange.replace(/~/g,'-').replace(/\s/g,'')}_${tab}.csv`;
  a.click();URL.revokeObjectURL(url);
}

async function loadHtml2Canvas() {
  if (window.html2canvas) return;
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  });
}
async function captureAndCopy(ref, filename) {
  if (!ref.current) return;
  await loadHtml2Canvas();
  const canvas = await window.html2canvas(ref.current, {
    backgroundColor: '#f8fafc', scale: 2, useCORS: true, logging: false,
  });
  return new Promise((resolve) => {
    canvas.toBlob(async (blob) => {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        alert('📋 클립보드에 복사됐어요! 슬랙/카톡에 붙여넣기 하세요.');
      } catch {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = filename; a.click();
        URL.revokeObjectURL(url);
      }
      resolve();
    }, 'image/png');
  });
}

// 소재 원본 확대 모달 (이미지 / 영상 재생)
function CreativeLightbox({ item, onClose, brand }) {
  useEffect(() => {
    if (!item) return;
    const h = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', h);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', h); document.body.style.overflow = ''; };
  }, [item, onClose]);
  if (!item) return null;
  const src = item.fullImage || item.thumbnail;
  return (
    <div className="fixed inset-0 z-[9998] bg-black/80 flex items-center justify-center p-4"
      onClick={onClose}>
      <div className="bg-white rounded-2xl overflow-hidden max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl"
        onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-gray-100">
          <div className="min-w-0">
            <p className="font-bold text-gray-900 truncate">{item.name}</p>
            <p className="text-sm text-gray-400 truncate">{item.adsetName} · {item.campaignName}</p>
          </div>
          <button onClick={onClose} className="shrink-0 w-9 h-9 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 text-lg font-bold">✕</button>
        </div>

        <div className="flex-1 overflow-auto bg-gray-900 flex items-center justify-center min-h-[300px]">
          {item.videoSource
            ? <video src={item.videoSource} poster={src || undefined} controls autoPlay loop
                className="max-h-[60vh] w-auto max-w-full"/>
            : src
              ? <img src={src} alt={item.name} className="max-h-[60vh] w-auto max-w-full object-contain"/>
              : <div className="text-gray-500 py-20">미리보기를 불러올 수 없습니다</div>
          }
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-gray-100 border-t border-gray-100">
          {[
            ['광고비', krw(item.spend)],
            ['매출액', krw(item.revenue)],
            ['ROAS', `${item.roas}%`],
            ['CTR', ctr(item.clicks, item.impressions)],
          ].map(([l, v], i) => (
            <div key={l} className="bg-white px-4 py-3">
              <p className="text-xs text-gray-400 font-semibold mb-0.5">{l}</p>
              <p className={`text-base font-bold ${i === 2 ? roasCls(item.roas) : 'text-gray-900'}`}>{v}</p>
            </div>
          ))}
        </div>

        {item.permalink && (
          <a href={item.permalink} target="_blank" rel="noreferrer"
            className="px-5 py-3 text-sm font-semibold text-center border-t border-gray-100 hover:bg-gray-50"
            style={{color: brand.color}}>
            Meta에서 원본 보기 ↗
          </a>
        )}
      </div>
    </div>
  );
}

// 갤러리 카드
function CreativeCard({ item, onOpen, brand }) {
  const src = item.fullImage || item.thumbnail;
  return (
    <button onClick={() => onOpen(item)}
      className="group text-left bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm hover:shadow-xl hover:-translate-y-0.5 transition-all">
      <div className="relative aspect-square bg-gray-100 overflow-hidden">
        {src
          ? <img src={src} alt={item.name} loading="lazy"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              onError={e => { e.target.style.display = 'none'; }}/>
          : <div className="w-full h-full flex items-center justify-center text-4xl text-gray-300">🖼</div>
        }
        {item.videoSource && (
          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/60 text-white text-xs font-bold">▶ 영상</span>
        )}
        <span className={`absolute top-2 right-2 px-2 py-0.5 rounded-md text-xs font-bold text-white ${
          item.roas >= 300 ? 'bg-blue-600' : item.roas >= 150 ? 'bg-amber-500' : item.roas > 0 ? 'bg-rose-500' : 'bg-gray-400'
        }`}>
          ROAS {item.roas}%
        </span>
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-3 pt-8 pb-2.5">
          <p className="text-white text-sm font-bold truncate">{item.name}</p>
          <p className="text-white/60 text-xs truncate">{item.adsetName}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 divide-x divide-gray-100">
        <div className="px-3 py-2.5">
          <p className="text-[11px] text-gray-400 font-semibold">광고비</p>
          <p className="text-sm font-bold text-gray-700 truncate">{krw(item.spend)}</p>
        </div>
        <div className="px-3 py-2.5">
          <p className="text-[11px] text-gray-400 font-semibold">매출액</p>
          <p className={`text-sm font-bold truncate ${item.revenue > 0 ? 'text-gray-900' : 'text-gray-300'}`}>{krw(item.revenue)}</p>
        </div>
      </div>
    </button>
  );
}

export default function Dashboard({ brand }) {
  const router = useRouter();
  const overviewRef = useRef(null);
  const adsetTableRef = useRef(null);
  const [copying, setCopying] = useState(false);
  const [adsetCopying, setAdsetCopying] = useState(false);

  const [preset,setPreset]=useState('today');
  const [customStart,setCustomStart]=useState('');
  const [customEnd,setCustomEnd]=useState('');
  const customEndRef=useRef(null);
  const [rangeRestored,setRangeRestored]=useState(false);

  // 선택한 기간을 세션에 저장해 두고, 다른 페이지 갔다 와도 유지
  useEffect(()=>{
    try{
      const s=JSON.parse(sessionStorage.getItem('dash_range')||'null');
      if(s&&s.preset){setPreset(s.preset);setCustomStart(s.customStart||'');setCustomEnd(s.customEnd||'');}
    }catch{}
    setRangeRestored(true);
  },[]);
  useEffect(()=>{
    if(!rangeRestored) return;
    try{sessionStorage.setItem('dash_range',JSON.stringify({preset,customStart,customEnd}));}catch{}
  },[rangeRestored,preset,customStart,customEnd]);
  const [compare,setCompare]=useState(false);
  const [compareMode,setCompareMode]=useState('prev'); // prev | yoy
  const [unmatched,setUnmatched]=useState(0);
  const reqRef=useRef(0);
  const [tab,setTab]=useState('campaign');
  const [adsetSubTab,setAdsetSubTab]=useState('adset');
  const [selectedAdsets,setSelectedAdsets]=useState([]);
  const pendingAdsetsRef=useRef(null); // 광고세트 → 소재 탭 이동 시 적용할 필터
  const [data,setData]=useState([]);
  const [prevData,setPrevData]=useState([]);
  const [adRevenue,setAdRevenue]=useState(0);
  const [viralRevenue,setViralRevenue]=useState(0);
  const [prevAdRevenue,setPrevAdRevenue]=useState(0);
  const [prevViralRevenue,setPrevViralRevenue]=useState(0);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [lastUpdated,setLastUpdated]=useState(null);
  const [hoverThumb,setHoverThumb]=useState(null);
  const [adViewMode,setAdViewMode]=useState('list');   // list | gallery
  const [gallerySort,setGallerySort]=useState('roas');
  const [lightbox,setLightbox]=useState(null);

  const getRange=useCallback(()=>preset==='custom'?[customStart,customEnd]:getPresetRange(preset),[preset,customStart,customEnd]);

  const load=useCallback(async()=>{
    const [start,end]=getRange();
    if(!start||!end||start>end) return;
    const my=++reqRef.current;              // 마지막 요청만 화면에 반영 (늦게 온 이전 응답이 덮어쓰지 않게)
    const stale=()=>my!==reqRef.current;
    setLoading(true);setError('');
    try {
      const r=await fetch(`/api/dashboard?brand=${brand.id}&startDate=${start}&endDate=${end}&level=${tab}`);
      const j=await r.json();
      if(stale()) return;
      if(j.error) throw new Error(j.error);
      setData(sortByCampaign(j.data||[]));setAdRevenue(j.adRevenue||0);setViralRevenue(j.viralRevenue||0);setUnmatched(j.unmatchedRevenue||0);
      if(compare){
        const [ps,pe]=getCompareRange(start,end,compareMode);
        const pr=await fetch(`/api/dashboard?brand=${brand.id}&startDate=${ps}&endDate=${pe}&level=${tab}`);
        const pj=await pr.json();
        if(stale()) return;
        setPrevData(sortByCampaign(pj.data||[]));setPrevAdRevenue(pj.adRevenue||0);setPrevViralRevenue(pj.viralRevenue||0);
      } else {setPrevData([]);setPrevAdRevenue(0);setPrevViralRevenue(0);}
      setLastUpdated(new Date().toLocaleTimeString('ko-KR'));
    } catch(e){
      if(stale()) return;
      // 실패하면 이전 기간 숫자를 남기지 않고 비움
      setError(e.message);setData([]);setAdRevenue(0);setViralRevenue(0);setUnmatched(0);setPrevData([]);setPrevAdRevenue(0);setPrevViralRevenue(0);
    } finally{ if(!stale()) setLoading(false); }
  },[getRange,tab,compare,compareMode,brand.id]);

  useEffect(()=>{if(!rangeRestored) return;load();setSelectedAdsets(pendingAdsetsRef.current||[]);pendingAdsetsRef.current=null;},[load,rangeRestored]);

  // 광고세트 행 클릭 → 소재 탭으로 이동 + 해당 세트 소재만 필터
  const goToAds=(adsetNames)=>{
    if(!adsetNames||!adsetNames.length) return;
    pendingAdsetsRef.current=adsetNames;
    setAdViewMode('list');
    setTab('ad');
    if(typeof window!=='undefined') window.scrollTo({top:document.getElementById('perf-tabs')?.offsetTop-20||0,behavior:'smooth'});
  };

  const totals={...sumRows(data)};
  totals.roas=totals.spend>0?Math.round((adRevenue+viralRevenue)/totals.spend*1000)/10:0;
  totals.daRoas=totals.spend>0?Math.round(adRevenue/totals.spend*1000)/10:0;
  const prevTotals={...sumRows(prevData)};
  prevTotals.roas=prevTotals.spend>0?Math.round((prevAdRevenue+prevViralRevenue)/prevTotals.spend*1000)/10:0;
  prevTotals.daRoas=prevTotals.spend>0?Math.round(prevAdRevenue/prevTotals.spend*1000)/10:0;

  const [rangeStart,rangeEnd]=getRange();
  const [prevStart,prevEnd]=rangeStart&&rangeEnd?getCompareRange(rangeStart,rangeEnd,compareMode):['',''];
  const dateRangeLabel=rangeStart===rangeEnd?rangeStart:`${rangeStart} ~ ${rangeEnd}`;

  const copyOverview = async () => {
    setCopying(true);
    try { await captureAndCopy(overviewRef, `${brand.name}_개요_${dateRangeLabel.replace(/\s/g,'')}.png`); }
    catch(e) { alert('캡처 실패: ' + e.message); }
    finally { setCopying(false); }
  };
  const copyAdsetTable = async () => {
    setAdsetCopying(true);
    try { await captureAndCopy(adsetTableRef, `${brand.name}_광고세트_${adsetSubTab==='product'?'제품별':'세트별'}_${dateRangeLabel.replace(/\s/g,'')}.png`); }
    catch(e) { alert('캡처 실패: ' + e.message); }
    finally { setAdsetCopying(false); }
  };

  const adsetOptions=tab==='ad'?[...new Set(data.map(d=>d.adsetName).filter(Boolean))].sort():[];
  const filteredAds=selectedAdsets.length>0?data.filter(d=>selectedAdsets.includes(d.adsetName)):data;
  const productGroupData=adsetSubTab==='product'?groupByProduct(data,brand):[];
  const prevProductGroupData=adsetSubTab==='product'&&compare?groupByProduct(prevData,brand):[];
  const displayData=tab==='adset'&&adsetSubTab==='product'?productGroupData:tab==='ad'?filteredAds:data;
  const galleryData=[...filteredAds].sort((a,b)=>(b[gallerySort]||0)-(a[gallerySort]||0));
  const dispTotals={...sumRows(displayData)};
  dispTotals.roas=dispTotals.spend>0?Math.round(dispTotals.revenue/dispTotals.spend*1000)/10:0;

  const PRESETS=[
    {v:'today',l:'오늘'},{v:'yesterday',l:'어제'},{v:'thisWeek',l:'이번 주'},{v:'lastWeek',l:'지난 주'},{v:'lastLastWeek',l:'지지난 주'},
    {v:'last7',l:'최근 7일'},{v:'last14',l:'최근 14일'},{v:'last30',l:'최근 30일'},
    {v:'thisMonth',l:'이번 달'},{v:'lastMonth',l:'지난 달'},{v:'custom',l:'직접 설정'},
  ];
  const TABS=[{v:'campaign',l:'📊 캠페인'},{v:'adset',l:'🎯 광고세트'},{v:'ad',l:'🖼 소재'}];
  const logout=()=>{sessionStorage.removeItem('dash_auth');router.push('/');};
  const BC = brand.color;

  return (
    <div className="min-h-screen bg-slate-50" style={{fontFamily:"'Pretendard','Apple SD Gothic Neo',sans-serif"}}>
      <Head>
        <title>{`THREEPEAT Meta Ads Dashboard | ${brand.name}`}</title>
        <meta name="viewport" content="width=device-width,initial-scale=1"/>
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.css"/>
      </Head>

      <CreativeLightbox item={lightbox} onClose={()=>setLightbox(null)} brand={brand}/>

      {hoverThumb&&adViewMode==='list'&&(
        <div className="fixed z-[9999] pointer-events-none" style={{top:Math.max(8,hoverThumb.y-250),left:hoverThumb.x+24}}>
          <img src={hoverThumb.src} className="w-64 h-64 object-cover rounded-2xl shadow-2xl border-2 border-white"/>
        </div>
      )}

      {/* 헤더 */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-20 shadow-sm">
        <div className="max-w-screen-xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button onClick={()=>{setPreset('today');setSelectedAdsets([]);}}
              className="flex items-center gap-4 hover:opacity-80 transition-opacity">
              <div className="w-12 h-12 rounded-xl shadow-md bg-white border border-gray-100 flex items-center justify-center overflow-hidden">
                <img src={brand.logo} alt={brand.name} className="w-8 h-8 object-contain"
                  onError={e=>{e.target.style.display='none';}}/>
              </div>
              <div className="text-left">
                <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5">
                  <span className="px-3 py-1 rounded-full text-white text-xs font-bold whitespace-nowrap" style={{background:BC}}>{brand.name}</span>
                  <p className="text-base sm:text-lg font-bold text-gray-900 whitespace-nowrap">Meta Ads Dashboard</p>
                  <span className="hidden sm:inline text-gray-300">|</span>
                  <p className="w-full sm:w-auto text-[11px] text-gray-300 sm:text-sm sm:text-gray-400">
                    Meta Ads × GA4 통합 효율 분석
                  </p>
                </div>
              </div>
            </button>
          </div>
          <div className="flex items-center gap-3">
            {lastUpdated&&<span className="text-sm text-gray-400 hidden lg:inline">업데이트: {lastUpdated}</span>}
            <button onClick={()=>{const [s,e]=getRange();router.push(`/${brand.id}/decisions${s&&e?`?start=${s}&end=${e}`:''}`);}}
              className="px-4 py-2.5 text-white rounded-xl text-sm font-bold shadow-sm hover:opacity-90 transition-opacity whitespace-nowrap"
              style={{background:'linear-gradient(135deg,#F97316,#EF4444)'}}>
              🩺 광고 진단
            </button>
            <button onClick={()=>router.push('/')}
              className="px-3 py-2.5 border border-gray-200 text-gray-500 rounded-xl text-sm font-semibold hover:bg-gray-50 transition-colors whitespace-nowrap">
              🔀 브랜드 변경
            </button>
            <button onClick={load} disabled={loading}
              className="flex items-center gap-2 px-4 py-2.5 text-white rounded-xl text-sm font-bold transition-colors shadow-sm disabled:opacity-60"
              style={{background:BC}}>
              {loading?<Spinner/>:<span>🔄</span>}
              <span className="hidden sm:inline">새로고침</span>
            </button>
            <button onClick={logout} className="px-3 py-2.5 border border-gray-200 text-gray-500 rounded-xl text-sm font-semibold hover:bg-gray-50 transition-colors">
              로그아웃
            </button>
          </div>
        </div>
      </header>

      {/* 날짜 필터 */}
      <div className="bg-white border-b border-gray-100">
        <div className="max-w-screen-xl mx-auto px-6 py-4">
          <div className="flex flex-wrap items-center gap-2">
            {PRESETS.map(p=>(
              <button key={p.v} onClick={()=>setPreset(p.v)}
                className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${preset===p.v?'text-white shadow-sm':'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                style={preset===p.v?{background:BC}:{}}>
                {p.l}
              </button>
            ))}
            {preset==='custom'&&(
              <div className="flex items-center gap-2 ml-1">
                <input type="date" value={customStart}
                  onChange={e=>{
                    setCustomStart(e.target.value);
                    // 시작일을 고르면 곧바로 종료일 달력이 열리도록
                    if(e.target.value) requestAnimationFrame(()=>{try{customEndRef.current?.focus();customEndRef.current?.showPicker?.();}catch{}});
                  }}
                  className="border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300"/>
                <span className="text-gray-400 font-semibold">~</span>
                <input type="date" ref={customEndRef} value={customEnd} min={customStart||undefined} onChange={e=>setCustomEnd(e.target.value)} className="border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300"/>
              </div>
            )}
            <div className="ml-auto flex items-center gap-3 shrink-0">
              {compare&&(
                <select value={compareMode} onChange={e=>setCompareMode(e.target.value)}
                  className="border border-gray-300 rounded-lg px-2 py-1 text-sm text-gray-600 bg-white">
                  <option value="prev">직전 기간</option>
                  <option value="yoy">전년 같은 기간</option>
                </select>
              )}
              <span className="text-sm text-gray-500 font-medium whitespace-nowrap">비교</span>
              <button onClick={()=>setCompare(!compare)}
                className={`relative w-12 h-6 rounded-full transition-colors ${compare?'':'bg-gray-300'}`}
                style={compare?{background:BC}:{}}>
                <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform duration-200 ${compare?'translate-x-6':''}`}/>
              </button>
            </div>
          </div>
          {rangeStart&&(
            <p className="mt-2 text-sm text-gray-400 font-medium">
              📅 {dateRangeLabel}
              {compare&&prevStart&&<span className="ml-3 text-blue-400">| 비교: {prevStart} ~ {prevEnd}</span>}
            </p>
          )}
        </div>
      </div>

      <main className="max-w-screen-xl mx-auto px-6 py-6 space-y-6">
        {error&&<div className="p-5 bg-red-50 border border-red-200 rounded-2xl text-base text-red-700"><strong>⚠️ 오류:</strong> {error}</div>}

        {/* 개요 섹션 */}
        <div ref={overviewRef} className="rounded-2xl p-1">
          <div className="flex items-center gap-2 mb-3 px-1">
            <span className="text-sm font-bold" style={{color:BC}}>{brand.name}</span>
            <span className="text-sm text-gray-500 font-medium">· 📅 {dateRangeLabel}</span>
            {compare&&prevStart&&<span className="text-sm text-blue-400">| 비교: {prevStart} ~ {prevEnd}</span>}
          </div>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3 flex-1">
              <span className="text-xs font-bold text-gray-400 uppercase tracking-widest whitespace-nowrap">개요</span>
              <div className="flex-1 h-px bg-gray-200"/>
            </div>
            <button onClick={copyOverview} disabled={copying}
              className="ml-3 flex items-center gap-1.5 px-3 py-1.5 border border-gray-200 text-gray-500 rounded-xl text-xs font-bold hover:bg-gray-50 disabled:opacity-60 transition-colors shrink-0">
              {copying?'⏳':'📋'} {copying?'캡처 중…':'COPY'}
            </button>
          </div>
          <div className="grid grid-cols-4 gap-4">
            <Card brand={brand} label="광고비 (Meta)" value={krw(totals.spend)} curr={totals.spend} prev={compare?prevTotals.spend:undefined} loading={loading} deltaType="currency"/>
            <Card brand={brand} label="총 매출 (GA4·SNS)" value={krw(adRevenue+viralRevenue)} curr={adRevenue+viralRevenue} prev={compare?prevAdRevenue+prevViralRevenue:undefined} loading={loading} deltaType="currency"/>
            <Card brand={brand} label="통합 ROAS (DA+바이럴)" value={`${totals.roas}%`} curr={totals.roas} prev={compare?prevTotals.roas:undefined} isRoas roasVal={totals.roas} loading={loading} deltaType="pct"/>
            <Card brand={brand} label="DA ROAS (광고매출÷광고비)" value={`${totals.daRoas}%`} curr={totals.daRoas} prev={compare?prevTotals.daRoas:undefined} isRoas roasVal={totals.daRoas} loading={loading} deltaType="pct"/>
          </div>
          <div className="grid grid-cols-4 gap-4 mt-4">
            <Card brand={brand} label="도달" value={num(totals.reach)} curr={totals.reach} prev={compare?prevTotals.reach:undefined} loading={loading} deltaType="number"/>
            <Card brand={brand} label="노출" value={num(totals.impressions)} curr={totals.impressions} prev={compare?prevTotals.impressions:undefined} loading={loading} deltaType="number"/>
            <Card brand={brand} label="클릭 수" value={num(totals.clicks)} curr={totals.clicks} prev={compare?prevTotals.clicks:undefined} loading={loading} deltaType="number"/>
            <Card brand={brand} label="클릭률 (CTR)" value={ctr(totals.clicks,totals.impressions)} curr={totals.impressions>0?totals.clicks/totals.impressions*100:0} prev={compare&&prevTotals.impressions>0?prevTotals.clicks/prevTotals.impressions*100:undefined} loading={loading} sub="클릭 ÷ 노출" deltaType="pct"/>
          </div>
          <div className="mt-4">
            <SectionLabel>자사몰 (GA4) 매출 개요 — SNS 채널 기준 (fb / insta / ig)</SectionLabel>
            <div className="grid grid-cols-2 gap-4">
              <div onClick={()=>router.push(`/${brand.id}/da-revenue?start=${rangeStart}&end=${rangeEnd}`)} className="cursor-pointer hover:shadow-md transition-shadow">
                <Card brand={brand} label="📣 DA 광고 매출  →" value={krw(adRevenue)} curr={adRevenue} prev={compare?prevAdRevenue:undefined} loading={loading} accent sub={unmatched>0?`클릭하면 상세 보기 · 이 중 소재 미연결 ${krw(unmatched)} (UTM 누락·이름 불일치)`:'클릭하면 상세 보기'} deltaType="currency"/>
              </div>
              <div onClick={()=>router.push(`/${brand.id}/viral-revenue?start=${rangeStart}&end=${rangeEnd}`)} className="cursor-pointer hover:shadow-md transition-shadow">
                <Card brand={brand} label="📱 SNS 바이럴 매출  →" value={krw(viralRevenue)} curr={viralRevenue} prev={compare?prevViralRevenue:undefined} loading={loading} accent sub="클릭하면 상세 보기" deltaType="currency"/>
              </div>
            </div>
          </div>
        </div>

        {/* 테이블 */}
        <div id="perf-tabs" className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm">
          <div className="flex items-center border-b border-gray-100 overflow-x-auto">
            {TABS.map(t=>(
              <button key={t.v} onClick={()=>{setTab(t.v);setSelectedAdsets([]);}}
                className={`px-7 py-4 text-base font-bold border-b-2 whitespace-nowrap transition-colors ${tab===t.v?'bg-gray-50':'border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50'}`}
                style={tab===t.v?{borderColor:BC,color:BC}:{}}>
                {t.l}
              </button>
            ))}
            <div className="ml-auto px-4 flex items-center gap-3">
              <button onClick={()=>exportToCSV(displayData,tab,dateRangeLabel,brand)} disabled={!displayData.length}
                className="flex items-center gap-1.5 px-3 py-2 border border-gray-200 text-gray-600 rounded-xl text-sm font-semibold hover:bg-gray-50 disabled:opacity-40 transition-colors">
                📥 CSV
              </button>
              <span className="text-sm text-gray-400 font-medium whitespace-nowrap">{loading?'로딩 중…':`${displayData.length}건`}</span>
            </div>
          </div>

          {tab==='ad'&&(
            <div className="flex items-center flex-wrap gap-3 px-5 py-3 border-b border-gray-100 bg-gray-50/50">
              <div className="flex rounded-xl overflow-hidden border border-gray-200 bg-white">
                {[{v:'list',l:'☰ 리스트'},{v:'gallery',l:'▦ 갤러리'}].map(m=>(
                  <button key={m.v} onClick={()=>setAdViewMode(m.v)}
                    className={`px-4 py-2 text-sm font-bold transition-colors ${adViewMode===m.v?'text-white':'text-gray-500 hover:bg-gray-50'}`}
                    style={adViewMode===m.v?{background:BC}:{}}>
                    {m.l}
                  </button>
                ))}
              </div>
              {adsetOptions.length>0&&(
                <>
                  <span className="text-sm text-gray-500 font-semibold whitespace-nowrap">광고세트 필터:</span>
                  <MultiAdsetSelect options={adsetOptions} selected={selectedAdsets} onChange={setSelectedAdsets}/>
                  {selectedAdsets.length>0&&(
                    <button onClick={()=>setSelectedAdsets([])} className="text-sm text-gray-400 hover:text-gray-600 font-medium">✕ 초기화</button>
                  )}
                </>
              )}
              {adViewMode==='gallery'&&(
                <div className="ml-auto flex items-center gap-2">
                  <span className="text-sm text-gray-400 font-medium">정렬:</span>
                  {[{v:'roas',l:'ROAS순'},{v:'revenue',l:'매출액순'},{v:'spend',l:'광고비순'}].map(o=>(
                    <button key={o.v} onClick={()=>setGallerySort(o.v)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${gallerySort===o.v?'text-white':'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
                      style={gallerySort===o.v?{background:BC}:{}}>
                      {o.l}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab==='adset'&&(
            <div className="flex items-center border-b border-gray-100 bg-gray-50/50">
              <div className="flex">
                {[{v:'adset',l:'세트별'},{v:'product',l:'캠페인 · 제품별'}].map(st=>(
                  <button key={st.v} onClick={()=>setAdsetSubTab(st.v)}
                    className={`px-6 py-3 text-sm font-bold transition-colors ${adsetSubTab===st.v?'border-b-2 bg-white':'text-gray-400 hover:text-gray-600'}`}
                    style={adsetSubTab===st.v?{color:BC,borderColor:BC}:{}}>
                    {st.l}
                  </button>
                ))}
              </div>
              <div className="ml-auto px-4">
                <button onClick={copyAdsetTable} disabled={adsetCopying}
                  className="flex items-center gap-1.5 px-3 py-1.5 border border-gray-200 text-gray-500 rounded-xl text-xs font-bold hover:bg-gray-50 disabled:opacity-60 transition-colors bg-white">
                  {adsetCopying?'⏳':'📋'} {adsetCopying?'캡처 중…':'COPY'}
                </button>
              </div>
            </div>
          )}

          {loading?(
            <div className="flex flex-col items-center justify-center h-56 gap-4">
              <Spinner/><p className="text-base text-gray-400">데이터 불러오는 중…</p>
            </div>
          ):tab==='ad'&&adViewMode==='gallery'?(
            galleryData.length===0?(
              <div className="px-5 py-20 text-center">
                <p className="text-4xl mb-3">📭</p><p className="text-gray-400 text-base">데이터가 없습니다.</p>
              </div>
            ):(
              <div className="p-5 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {galleryData.map((item,i)=>(
                  <CreativeCard key={item.id||i} item={item} onOpen={setLightbox} brand={brand}/>
                ))}
              </div>
            )
          ):(
            <div className="overflow-x-auto" ref={tab==='adset'?adsetTableRef:null}>
              {tab==='adset'&&(
                <div className="flex items-center gap-2 px-5 pt-3 pb-1">
                  <span className="text-xs font-bold" style={{color:BC}}>{brand.name}</span>
                  <span className="text-xs text-gray-400 font-medium">· 📅 {dateRangeLabel}</span>
                  {compare&&prevStart&&<span className="text-xs text-blue-400">| 비교: {prevStart} ~ {prevEnd}</span>}
                </div>
              )}
              <table className="w-full text-base">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200">
                    {tab==='ad'&&<th className="px-5 py-4 text-left text-sm font-bold text-gray-500 uppercase w-24">썸네일</th>}
                    <th className="px-5 py-4 text-left text-sm font-bold text-gray-500 uppercase min-w-[200px]">
                      {tab==='campaign'?'캠페인명':tab==='adset'?(adsetSubTab==='product'?'캠페인 / 제품':'광고세트명'):'소재명'}
                    </th>
                    {tab!=='campaign'&&adsetSubTab!=='product'&&<th className="px-5 py-4 text-left text-sm font-bold text-gray-500 uppercase min-w-[130px]">캠페인</th>}
                    {tab==='adset'&&<th className="px-5 py-4 text-right text-sm font-bold text-gray-500 uppercase whitespace-nowrap">일예산</th>}
                    {['광고비','매출액','ROAS','도달','노출','클릭','CTR'].map(h=>(
                      <th key={h} className="px-5 py-4 text-right text-sm font-bold text-gray-500 uppercase whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {displayData.length===0?(
                    <tr><td colSpan={13} className="px-5 py-20 text-center">
                      <p className="text-4xl mb-3">📭</p><p className="text-gray-400 text-base">데이터가 없습니다.</p>
                    </td></tr>
                  ):displayData.map((row,i)=>{
                    const prev = tab==='adset' && adsetSubTab==='product'
                      ? prevProductGroupData.find(p=>p.id===row.id)
                      : prevData.find(p=>p.id===row.id);
                    const showDelta = compare && prev;

                    return (
                      <tr key={i}
                        onClick={tab==='adset'?()=>goToAds(adsetSubTab==='product'?row.adsetNames:[row.name]):undefined}
                        title={tab==='adset'?'클릭하면 이 세트의 소재만 보기':undefined}
                        className={`group transition-colors ${tab==='adset'?'cursor-pointer hover:bg-blue-50':'hover:bg-gray-50'}`}>
                        {tab==='ad'&&(
                          <td className="px-5 py-3">
                            {row.thumbnail
                              ?<div onClick={()=>setLightbox(row)}
                                  className="w-20 h-20 rounded-xl overflow-hidden border border-gray-200 shadow-sm cursor-zoom-in bg-gray-100 flex-shrink-0">
                                  <img src={row.thumbnail} alt="" className="w-full h-full object-cover"
                                    onMouseEnter={e=>setHoverThumb({src:row.thumbnail,x:e.clientX,y:e.clientY})}
                                    onMouseMove={e=>setHoverThumb(p=>p?{...p,x:e.clientX,y:e.clientY}:null)}
                                    onMouseLeave={()=>setHoverThumb(null)}
                                    onError={e=>{e.target.parentElement.innerHTML='<div class="w-full h-full flex items-center justify-center text-2xl text-gray-300">🖼</div>';}}/>
                                </div>
                              :<div className="w-20 h-20 rounded-xl bg-gray-100 flex items-center justify-center text-gray-300 text-2xl border border-gray-200">🖼</div>
                            }
                          </td>
                        )}
                        <td className="px-5 py-4">
                          {adsetSubTab==='product'&&tab==='adset'?(
                            <div>
                              <p className="text-sm text-gray-400 mb-0.5 font-medium">{row.campaignName}</p>
                              <p className="font-bold text-gray-900 text-base">{row.product}</p>
                              <p className="text-xs text-gray-300 mt-0.5">{row.count}개 세트 <span className="hidden group-hover:inline font-semibold" style={{color:BC}}>· 소재 보기 →</span></p>
                            </div>
                          ):(
                            <div>
                              <p className="font-semibold text-gray-900 truncate max-w-xs text-base" title={row.name}>{row.name}</p>
                              {tab==='adset'&&<p className="hidden group-hover:block text-xs font-semibold mt-0.5" style={{color:BC}}>소재 보기 →</p>}
                              {tab==='ad'&&row.adsetName&&(
                                <button onClick={()=>setSelectedAdsets([row.adsetName])}
                                  className="text-sm hover:underline mt-0.5 text-left truncate max-w-xs block font-medium" style={{color:BC}}>
                                  {row.adsetName}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                        {tab!=='campaign'&&adsetSubTab!=='product'&&(
                          <td className="px-5 py-4"><p className="text-sm text-gray-400 truncate max-w-[150px] font-medium" title={row.campaignName}>{row.campaignName}</p></td>
                        )}
                        {tab==='adset'&&(
                          <td className="px-5 py-4 text-right whitespace-nowrap">
                            {row.dailyBudget>0?<span className="text-gray-700 font-semibold">{krw(row.dailyBudget)}</span>:<span className="text-sm text-gray-300">CBO</span>}
                          </td>
                        )}
                        <td className="px-5 py-4 text-right whitespace-nowrap">
                          <span className="text-gray-700 font-semibold">{krw(row.spend)}</span>
                          {tab==='adset'
                            ? <SmallDelta curr={row.spend} prev={showDelta?prev.spend:null} type="currency"/>
                            : showDelta&&<DeltaBadge curr={row.spend} prev={prev.spend} type="currency"/>
                          }
                        </td>
                        <td className="px-5 py-4 text-right whitespace-nowrap">
                          <span className={row.revenue>0?'text-gray-700 font-semibold':'text-gray-300'}>{krw(row.revenue)}</span>
                          {tab==='adset'
                            ? <SmallDelta curr={row.revenue} prev={showDelta?prev.revenue:null} type="currency"/>
                            : showDelta&&<DeltaBadge curr={row.revenue} prev={prev.revenue} type="currency"/>
                          }
                        </td>
                        <td className="px-5 py-4 text-right whitespace-nowrap">
                          <span className={roasCls(row.roas)}>{row.roas}%</span>
                          {tab==='adset'
                            ? <SmallDelta curr={row.roas} prev={showDelta?prev.roas:null} type="pct"/>
                            : showDelta&&<DeltaBadge curr={row.roas} prev={prev.roas} type="pct"/>
                          }
                        </td>
                        <td className="px-5 py-4 text-right text-gray-600 font-medium whitespace-nowrap">
                          {num(row.reach)}
                          {tab==='adset'&&<SmallDelta curr={row.reach} prev={showDelta?prev.reach:null} type="number"/>}
                        </td>
                        <td className="px-5 py-4 text-right text-gray-600 font-medium whitespace-nowrap">
                          {num(row.impressions)}
                          {tab==='adset'&&<SmallDelta curr={row.impressions} prev={showDelta?prev.impressions:null} type="number"/>}
                        </td>
                        <td className="px-5 py-4 text-right text-gray-600 font-medium whitespace-nowrap">
                          {num(row.clicks)}
                          {tab==='adset'&&<SmallDelta curr={row.clicks} prev={showDelta?prev.clicks:null} type="number"/>}
                        </td>
                        <td className="px-5 py-4 text-right text-gray-600 font-medium whitespace-nowrap">
                          {ctr(row.clicks,row.impressions)}
                          {tab==='adset'&&showDelta&&<SmallDelta curr={row.impressions>0?row.clicks/row.impressions*100:0} prev={prev.impressions>0?prev.clicks/prev.impressions*100:null} type="pct"/>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {displayData.length>0&&(
                  <tfoot>
                    <tr className="border-t-2" style={{background:brand.colorSoft,borderColor:BC+'55'}}>
                      {tab==='ad'&&<td className="px-5 py-4"/>}
                      <td className="px-5 py-4 text-base font-bold" style={{color:BC}}>합계 / 전체</td>
                      {tab!=='campaign'&&adsetSubTab!=='product'&&<td className="px-5 py-4"/>}
                      {tab==='adset'&&<td className="px-5 py-4"/>}
                      <td className="px-5 py-4 text-right text-base font-bold whitespace-nowrap" style={{color:BC}}>{krw(dispTotals.spend)}</td>
                      <td className="px-5 py-4 text-right text-base font-bold whitespace-nowrap" style={{color:BC}}>{krw(dispTotals.revenue)}</td>
                      <td className={`px-5 py-4 text-right text-base whitespace-nowrap ${roasCls(dispTotals.roas)}`}>{dispTotals.roas}%</td>
                      <td className="px-5 py-4 text-right text-base font-bold" style={{color:BC}}>{num(dispTotals.reach)}</td>
                      <td className="px-5 py-4 text-right text-base font-bold" style={{color:BC}}>{num(dispTotals.impressions)}</td>
                      <td className="px-5 py-4 text-right text-base font-bold" style={{color:BC}}>{num(dispTotals.clicks)}</td>
                      <td className="px-5 py-4 text-right text-base font-bold" style={{color:BC}}>{ctr(dispTotals.clicks,dispTotals.impressions)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
        </div>

        <InsightPanel data={displayData} level={tab} dateRange={dateRangeLabel} brand={brand}/>

        <div className="flex items-center gap-5 text-sm text-gray-400 pb-3">
          <span className="font-semibold">ROAS:</span>
          <span className="text-blue-600 font-bold">■ 300%↑ 우수</span>
          <span className="text-amber-500 font-semibold">■ 150~299% 보통</span>
          <span className="text-rose-500 font-semibold">■ 150%↓ 주의</span>
          <span className="ml-auto text-gray-300 text-xs">GA4 SNS 필터: .*fb.*|.*insta.*|.*ig.*|.*l\.instagram.*</span>
        </div>
      </main>
    </div>
  );
}
