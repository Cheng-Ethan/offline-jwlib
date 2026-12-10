// Publications name paragraph and box layout with `du-*` classes but do not
// ship the stylesheet that defines them. Generate one scoped rule per class
// actually used, and keep it for the rest of the session.
const publicationDesignSeen=new Set();
let publicationDesignSheet=null;
const PUBLICATION_FONT_SIZES={baseMinus2:'0.8em',baseMinus1:'0.9em',base:'1em',basePlus1:'1.125em',basePlus2:'1.3em',basePlus3:'1.5em'};
const PUBLICATION_FRACTIONS={full:'100%',oneHalf:'50%',oneThird:'33.3333%',twoThirds:'66.6667%',oneQuarter:'25%',threeQuarters:'75%',oneFifth:'20%',twoFifths:'40%',threeFifths:'60%',fourFifths:'80%',oneSixth:'16.6667%',oneEighth:'12.5%',sevenEighths:'87.5%'};
const PUBLICATION_SIDES={top:['top'],bottom:['bottom'],left:['left'],right:['right'],inlineStart:['inline-start'],inlineEnd:['inline-end'],vertical:['top','bottom'],horizontal:['inline-start','inline-end']};
// Hue only; saturation and lightness are tuned to the app's muted palette.
const PUBLICATION_HUES={gray:210,coolGray:212,warmGray:30,red:355,maroon:350,coral:8,orange:24,amber:38,gold:42,yellow:48,brown:26,lime:78,green:140,sage:100,jade:160,mint:156,teal:184,turquoise:190,cyan:192,blue:208,indigo:226,purple:266};
function publicationDesignStyle(){
  if(publicationDesignSheet&&publicationDesignSheet.isConnected)return publicationDesignSheet;
  publicationDesignSheet=document.createElement('style');
  publicationDesignSheet.id='publicationDesignClasses';
  document.head.appendChild(publicationDesignSheet);
  return publicationDesignSheet;
}
function publicationSpace(value){
  if(value==='none'||value==='0')return '0';
  if(value==='auto')return 'auto';
  const negative=value.startsWith('negative-');
  const n=Number(negative?value.slice(9):value);
  if(!Number.isFinite(n))return null;
  return (negative?-n:n)*0.25+'em';
}
function publicationColor(value,background){
  const named=background
    ?{white:'#fff',black:'#000',bgSecondary:'var(--surface-3)'}
    :{white:'#fff',black:'var(--ink)',textDefault:'var(--ink)',textSubdued:'var(--muted)'};
  if(named[value])return named[value];
  if(value==='borderDefault'||value==='borderSubdued')return 'var(--line)';
  const m=/^([a-zA-Z]+)-(\d+)$/.exec(value);
  if(!m||PUBLICATION_HUES[m[1]]===undefined)return null;
  const lightness={50:96,100:92,200:85,300:76,400:65,500:54,600:44,700:36,800:29,900:23}[Number(m[2])];
  if(lightness===undefined)return null;
  const lowSat=/gray/i.test(m[1]);
  const saturation=lowSat?Math.min(16,background?12:14):(background?(Number(m[2])<=200?24:32):(Number(m[2])<=300?26:32));
  return `hsl(${PUBLICATION_HUES[m[1]]} ${saturation}% ${lightness}%)`;
}
function publicationDeclarations(prop,side,value){
  const sides=side?(PUBLICATION_SIDES[side]||[]):[''];
  if(!sides.length)return '';
  const set=(base,v)=>sides.map(s=>base+(s?'-'+s:'')+':'+v).join(';');
  switch(prop){
    case 'margin':case 'padding':{const v=publicationSpace(value);return v===null?'':set(prop,v)}
    case 'fontSize':return PUBLICATION_FONT_SIZES[value]?`font-size:${PUBLICATION_FONT_SIZES[value]}`:'';
    case 'fontWeight':return value==='bold'?'font-weight:700':value==='normal'?'font-weight:400':'';
    case 'letterSpacing':{const n=Number(value);return Number.isFinite(n)?`letter-spacing:${n*0.0125}em`:''}
    case 'textAlign':return /^(center|start|end|left|right)$/.test(value)?`text-align:${value}`:'';
    // `source` means the publication writes its own marker ("1．", "•") inside
    // the item, so the reader must not add a second browser marker.
    case 'listStyleType':{const t={none:'none',source:'none',disc:'disc',circle:'circle',lowerAlpha:'lower-alpha',upperAlpha:'upper-alpha'}[value];return t?`list-style-type:${t}`:''}
    case 'color':case 'bgColor':case 'borderColor':{
      const color=publicationColor(value,prop==='bgColor');
      if(!color)return '';
      if(prop==='color')return `color:${color}`;
      if(prop==='bgColor')return `background-color:${color}`;
      return sides.map(s=>`border${s?'-'+s:''}-color:${color}`).join(';');
    }
    case 'borderStyle':return /^(solid|dashed|dotted|none)$/.test(value)?sides.map(s=>`border${s?'-'+s:''}-style:${value}`).join(';'):'';
    case 'borderWidth':{const n=Number(value);return Number.isFinite(n)?sides.map(s=>`border${s?'-'+s:''}-width:${n}px`).join(';'):''}
    case 'borderRadius':return value==='circle'?'border-radius:50%':'';
    case 'width':return PUBLICATION_FRACTIONS[value]?`width:${PUBLICATION_FRACTIONS[value]}`:'';
    case 'float':return value==='inlineStart'?'float:left;margin-right:1em':value==='inlineEnd'?'float:right;margin-left:1em':'';
    case 'clear':return value==='both'?'clear:both':value==='inlineEnd'?'clear:right':'';
    case 'display':return value==='none'?'display:none':'';
    default:return '';
  }
}
function publicationDesignRule(cls){
  if(cls.length>80||!/^du-[A-Za-z0-9-]+$/.test(cls))return '';
  if(cls==='du-clearfix')return '.publication-content .du-clearfix.du-clearfix,.publication-content.du-clearfix.du-clearfix{display:flow-root}';
  const [head,value]=cls.slice(3).split('--');
  if(!value)return '';
  const parts=head.split('-');
  const prop=parts.shift();
  let children=false,side=null,breakpoint=null;
  for(const part of parts){
    if(part==='children')children=true;
    else if(part==='desktopOnly'||part==='mobileOnly')breakpoint=part;
    else if(PUBLICATION_SIDES[part]&&!side)side=part;
    else return '';
  }
  const declarations=publicationDeclarations(prop,side,value);
  if(!declarations)return '';
  const base='.'+cls+'.'+cls+(children?' > *':'');
  const selector='.publication-content '+base+',.publication-content'+base;
  const rule=selector+'{'+declarations+'}';
  if(!breakpoint)return rule;
  return '@container publication ('+(breakpoint==='desktopOnly'?'min-width:36rem':'max-width:35.99rem')+'){'+rule+'}';
}
function applyPublicationDesignClasses(root){
  if(!root)return;
  if(publicationDesignSeen.size>2000)return;
  const rules=[];
  const scan=el=>{
    if(!el||!el.classList)return;
    el.classList.forEach(cls=>{
      if(publicationDesignSeen.has(cls))return;
      publicationDesignSeen.add(cls);
      const rule=publicationDesignRule(cls);
      if(rule)rules.push(rule);
    });
  };
  scan(root);
  if(root.querySelectorAll)root.querySelectorAll('[class]').forEach(scan);
  if(!rules.length)return;
  publicationDesignStyle().textContent+=rules.join('\n')+'\n';
}
let publicationSheetSeq=0,publicationScopeSupported=null;
function supportsPublicationScope(){
  if(publicationScopeSupported!==null)return publicationScopeSupported;
  try{
    const probe=document.createElement('style');
    probe.textContent='@scope (.publication-scope-probe){.publication-scope-probe{color:red}}';
    document.head.appendChild(probe);
    publicationScopeSupported=!!(probe.sheet&&probe.sheet.cssRules&&probe.sheet.cssRules.length);
    probe.remove();
  }catch(e){publicationScopeSupported=false}
  return publicationScopeSupported;
}
// A publication's own <style> is untrusted and unscoped: run it only inside
// its article/panel. Older engines without @scope keep the base reader style
// instead of letting a publication restyle the whole app.
function applyPublicationStyles(content,css){
  const text=String(css||'').trim();
  if(!content||!text||!supportsPublicationScope())return;
  const scope='publication-sheet-'+(++publicationSheetSeq);
  content.classList.add(scope);
  const style=document.createElement('style');
  style.textContent='@scope (.'+scope+') {\n'+text+'\n}';
  content.parentNode.insertBefore(style,content);
}
try{if(window.__offlineLibrary){window.__offlineLibrary.publicationDesignDebug=applyPublicationDesignClasses;window.__offlineLibrary.publicationStylesDebug=applyPublicationStyles}}catch(e){}
