let authConfig=/* PUBLIC_CONFIG */null,configRequest,session;try{session=JSON.parse(localStorage.getItem('no9-session')||'null')}catch{session=null}
async function ensureAuthConfig(){
 if(authConfig)return authConfig;
 if(!configRequest)configRequest=fetch('/api/config').then(async r=>{if(!r.ok)throw Error('Bağlantı kurulamadı. Giriş yaparak yeniden deneyebilirsin.');authConfig=await r.json();return authConfig}).finally(()=>{configRequest=null});
 return configRequest;
}
async function authRequest(path,body,token=session?.access_token){await ensureAuthConfig();const r=await fetch(authConfig.url+'/auth/v1/'+path,{method:'POST',headers:{apikey:authConfig.key,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});const data=await r.json().catch(()=>({}));if(!r.ok)throw Error('Giriş işlemi tamamlanamadı. E-postanı, şifreni ve e-posta onayını kontrol et.');return data}
let authGeneration=0;
function saveSession(data,renew=false){if(!renew){authGeneration++;refreshing=null}session=data?.access_token?{...data,expires_at:Math.floor(Date.now()/1000)+(data.expires_in||3600)}:null;if(session)localStorage.setItem('no9-session',JSON.stringify(session));else localStorage.removeItem('no9-session')}
let refreshing;
async function acceptAuthRedirect(){
 const generation=authGeneration;
 const params=new URLSearchParams(location.hash.slice(1));
 if(!params.has('access_token')&&!params.has('error')&&!params.has('error_code'))return;
 history.replaceState(null,'',location.pathname+location.search);
 if(params.has('error')||params.has('error_code'))throw Error('Onay bağlantısı geçersiz veya süresi dolmuş. Yeniden giriş yap ya da yeni bir onay e-postası iste.');
 const token=params.get('access_token'),refresh=params.get('refresh_token');
 if(!token||!refresh)throw Error('Onay bağlantısı tamamlanamadı. E-posta ve şifrenle giriş yap.');
 const r=await fetch(authConfig.url+'/auth/v1/user',{headers:{apikey:authConfig.key,Authorization:'Bearer '+token}});
 if(!r.ok)throw Error('Onay oturumu geçersiz. E-posta ve şifrenle giriş yap.');
 const user=await r.json();
 if(generation!==authGeneration)return;
 saveSession({access_token:token,refresh_token:refresh,token_type:'bearer',expires_in:Number(params.get('expires_in'))||3600,user});
}
async function accessToken(){
 const generation=authGeneration;
 if(!session?.access_token)throw Error('Devam etmek i\u00e7in giri\u015f yap.');
 if(session.expires_at<Date.now()/1000+60){
  if(!refreshing)refreshing=authRequest('token?grant_type=refresh_token',{refresh_token:session.refresh_token})
   .then(data=>{
    if(generation!==authGeneration)return;
    if(!data.access_token)throw Error('Oturum yenilenemedi.');
    saveSession(data,true);
   }).catch(e=>{
    if(generation===authGeneration)clearAccount();
    throw e;
   }).finally(()=>{if(generation===authGeneration)refreshing=null});
  await refreshing;
 }
 if(generation!==authGeneration)throw Error('Oturum sona erdi.');
 return session.access_token;
}
function showLogin(signup=false){document.querySelector('#sync').textContent='Hesap girişi';document.querySelector('.status')?.classList.remove('error');document.querySelector('#content').innerHTML=`<div class="login-layout"><section class="login-brand" aria-label="no:9 Ankara Birası"><img src="/assets/no9-logo.png" alt="no:9 Ankara Birası — Ankara 2025, el yapımı sınırlı üretim" width="1402" height="1122"><h2>Ankara'dan, özenle.<br>İlk kadehe kadar birlikte.</h2><p>Mayalamadan şişelemeye, ilk içimden son şişeye: küçük atölyenin bütün hikâyesi burada.</p></section><section class="login-card"><div class="eyebrow">NO:9 BİRA DEFTERİ</div><h3>${signup?'Atölyeye ilk adım.':'Atölyene hoş geldin.'}</h3><p class="hint">${signup?'Hesabını oluştur, e-postanı doğrula.':'Biranın hikâyesine kaldığın yerden devam et.'}</p><form id="loginForm"><label for="email">E-posta</label><input id="email" name="email" type="email" autocomplete="email" placeholder="E-posta adresin" required><label for="password">Şifre</label><input id="password" name="password" type="password" minlength="8" autocomplete="${signup?'new-password':'current-password'}" placeholder="En az 8 karakter" required><p class="hint" id="authMessage" role="status"></p><div class="actions"><button type="button" class="secondary" id="switchAuth">${signup?'Giriş yap':'Hesap oluştur'}</button><button class="primary">${signup?'Kaydol':'Giriş yap'}</button></div></form><p class="hint">Ortak deftere erişim için atölye yöneticisinin seni eklemesi gerekir.</p></section></div>`;document.querySelector('#switchAuth').onclick=()=>showLogin(!signup);document.querySelector('#loginForm').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('.primary');button.disabled=true;try{const form=Object.fromEntries(new FormData(e.target));const data=await authRequest(signup?'signup?redirect_to='+encodeURIComponent(location.origin+'/'):'token?grant_type=password',form);if(data.access_token){saveSession(data);await load()}else document.querySelector('#authMessage').textContent='E-posta kutundaki onay bağlantısını aç, ardından giriş yap.'}catch(e){document.querySelector('#authMessage').textContent=e.message}finally{button.disabled=false}}}
async function startAuth(){if(!session?.access_token)showLogin();try{await ensureAuthConfig();await acceptAuthRedirect();if(session?.access_token)await load()}catch(e){if(session?.access_token)showLogin();document.querySelector('#authMessage').textContent=e.message}}
function clearAccount(){saveSession(null);drinkPending=false;drinkCooldown=0;$('#toast').style.display='none';demoStock=null;closeModal();$('#modal').innerHTML='';batches=[];user='';page='overview';filter='all';document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===page));showLogin()}

async function logout(){
 const token=session?.access_token;
 clearAccount();
 try{await authRequest('logout',{},token)}catch{}
}
