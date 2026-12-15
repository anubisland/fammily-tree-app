(function(){
  "use strict";

  // Decide how to render a person/moment photo, backward-compatibly: a Storage
  // path wins; else a legacy embedded base64 data URL; else nothing. Pure, so it
  // is unit-tested in node. The async URL for a path is resolved by the caller
  // via window.__ftPhotos.resolveURL. Declared here (function declaration, hoisted)
  // so both the node-guard branch below and the browser branch (near resizeImage)
  // can expose the same function on their respective globals.
  function ftPhotoSource(rec){
    if(rec && typeof rec.photoPath === 'string' && rec.photoPath) return { kind:'path', value: rec.photoPath };
    if(rec && typeof rec.photo === 'string' && rec.photo) return { kind:'base64', value: rec.photo };
    return { kind:'none', value:'' };
  }

  // People still holding an embedded base64 photo but no Storage path — the set
  // the gradual migration converts. Pure (takes the people map), so it is
  // unit-tested in node.
  function ftPhotosNeedingMigration(people){
    people = people || {};
    return Object.keys(people).filter(function(id){
      var p = people[id]; return !!(p && p.photo && !p.photoPath);
    });
  }

  // Node test hook: a self-contained pure nasab computer over a people map.
  // Runs before any DOM access so `require('./app.js')` works under node
  // (see scripts/names.test.cjs).
  if(typeof document === 'undefined'){
    var G = (typeof global !== 'undefined' ? global : this);
    G.__ftComputeFullName = function(people, id, lang){
      function own(p){ var n=p&&p.name; if(typeof n==='string') return n; if(!n) return ''; return n[lang]||n[lang==='ar'?'en':'ar']||''; }
      function father(p){ if(!p||!p.parentId) return null; var par=people[p.parentId]; if(!par) return null;
        if(par.gender==='m') return par; var sp=par.spouseIds&&par.spouseIds[0]?people[par.spouseIds[0]]:null; return (sp&&sp.gender==='m')?sp:null; }
      var parts=[], cur=people[id], guard=0; while(cur&&guard++<64){ parts.push(own(cur)); cur=father(cur); } return parts.filter(Boolean).join(' ');
    };
    // Date helpers mirror the runtime ones below (kept in sync); exposed for scripts/dates.test.cjs.
    G.__ftDateHelpers = (function(){
      function parseD(s){ if(!s) return null; var m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(s)); var d=m?new Date(+m[1],+m[2]-1,+m[3]):new Date(s); return isNaN(d.getTime())?null:d; }
      function greg(s,lang){ var d=parseD(s); if(!d) return ''; try{ return new Intl.DateTimeFormat(lang==='en'?'en-GB':'ar',{day:'numeric',month:'long',year:'numeric'}).format(d);}catch(e){return s;} }
      function hijri(s,lang){ var d=parseD(s); if(!d) return ''; try{ var loc=(lang==='en'?'en-US':'ar-SA')+'-u-ca-islamic-umalqura'; return new Intl.DateTimeFormat(loc,{day:'numeric',month:'long',year:'numeric',era:'short'}).format(d); }catch(e){return '';} }
      function age(b,ref){ var bd=parseD(b); if(!bd) return null; var r=ref?parseD(ref):new Date(); if(!r) return null; var a=r.getFullYear()-bd.getFullYear(); var m=r.getMonth()-bd.getMonth(); if(m<0||(m===0&&r.getDate()<bd.getDate())) a--; return a<0?null:a; }
      return {
        gregText:function(s,l){return greg(s,l||'ar');},
        hijriText:function(s,l){return hijri(s,l||'ar');},
        fmtDate:function(s,l){l=l||'ar'; var g=greg(s,l),h=hijri(s,l); return g?(h?(g+' — '+h):g):'';},
        ageYears:age,
        lifespanText:function(b,d,l){var n=age(b,d); if(n===null||!d) return ''; return (l==='en')?('lived '+n+' years'):('عاش '+n+' سنة');}
      };
    })();
    G.ftPhotoSource = ftPhotoSource;
    G.ftPhotosNeedingMigration = ftPhotosNeedingMigration;
    return;   // don't run the DOM app under node
  }

  /* Set html.dark before first paint (per persisted choice or OS setting) to avoid a flash. */
  try { document.documentElement.classList.toggle('dark',
    (function(m){ return m === 'dark' || (m === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); })(localStorage.getItem('ft_theme') || 'auto')); } catch(e){}
  /* Same for the font-size preference, so it doesn't visibly jump after load. */
  try {
    var __fs = localStorage.getItem('ft_fontscale');
    if(__fs === 'sm' || __fs === 'lg') document.documentElement.classList.add('fontscale-' + __fs);
  } catch(e){}

  /* ============== i18n ============== */
  var I18N = {
    appName:{ar:'شجرة العائلة', en:'Family Tree'},
    editHint:{ar:'اضغط على الاسم لتعديله', en:'Tap the name to edit it'},
    statMembers:{ar:'فرد', en:'Members'},
    statGenerations:{ar:'جيل', en:'Generations'},
    statRoot:{ar:'الجذر', en:'Root unit'},
    storageWarn:{ar:'⚠️ التخزين الدائم غير متاح الآن — التعديلات لن تُحفظ بعد إغلاق الصفحة. يمكنك تصدير نسخة احتياطية يدويًا.', en:'⚠️ Permanent storage is unavailable right now — changes won\'t be saved after closing this page. You can export a backup manually.'},
    tbBackup:{ar:'⬇ نسخة احتياطية', en:'⬇ Backup'},
    tbImport:{ar:'⬆ استيراد', en:'⬆ Import'},
    tbReset:{ar:'↺ شجرة جديدة', en:'↺ New tree'},
    emptyTitle:{ar:'ابدأ بشجرة عائلتك', en:'Start your family tree'},
    emptyDesc:{ar:'أدخل اسم الجد الأعلى — وزوجته إن أردت — لتبدأ في بناء الشجرة، ثم أضف الأبناء والأحفاد خطوة بخطوة.', en:'Enter the eldest ancestor\'s name — and their spouse if you like — to begin. Then add children and grandchildren step by step.'},
    rootNameLabel:{ar:'اسم الجد الأعلى *', en:'Eldest ancestor\'s name *'},
    rootNamePh:{ar:'مثال: عبد الله بن محمد', en:'e.g. John Smith'},
    rootSpouseLabel:{ar:'اسم الجدة (اختياري)', en:'Spouse\'s name (optional)'},
    rootSpousePh:{ar:'مثال: فاطمة', en:'e.g. Mary'},
    createBtn:{ar:'إنشاء الشجرة', en:'Create tree'},
    restoreBackup:{ar:'⬆ أو استعادة نسخة احتياطية', en:'⬆ Or restore a backup'},
    male:{ar:'ذكر', en:'Male'},
    female:{ar:'أنثى', en:'Female'},
    nameLabel:{ar:'الاسم *', en:'Name *'},
    nameEnLabel:{ar:'الاسم (English) *', en:'Name (English) *'},
    namePh:{ar:'اكتب الاسم هنا', en:'Enter name'},
    genderLabel:{ar:'النوع', en:'Gender'},
    birthLabel:{ar:'تاريخ الميلاد (اختياري)', en:'Date of birth (optional)'},
    deathLabel:{ar:'تاريخ الوفاة (اختياري)', en:'Date of death (optional)'},
    inMemory:{ar:'رحمه الله', en:'In memory'},
    deceasedLabel:{ar:'في ذمة الله (متوفّى)', en:'Deceased'},
    menuMarkDeceased:{ar:'🕊 تعيين من في ذمة الله', en:'🕊 Mark deceased'},
    markDeceasedTitle:{ar:'🕊 من في ذمة الله', en:'🕊 Mark deceased'},
    markDeceasedDesc:{ar:'فعّل الخانة لكل من توفّي (بلا حاجة لتاريخ). يُحفظ فورًا.', en:'Tick anyone who has passed (no date needed). Saves instantly.'},
    markDeceasedNone:{ar:'لا يوجد أفراد لعرضهم.', en:'No members to show.'},
    profileBirth:{ar:'الميلاد', en:'Born'},
    profileDeath:{ar:'الوفاة', en:'Died'},
    profileAge:{ar:'العمر', en:'Age'},
    relFather:{ar:'الأب', en:'Father'},
    relMother:{ar:'الأم', en:'Mother'},
    relSpouse:{ar:'الزوج/الزوجة', en:'Spouse'},
    relChildren:{ar:'الأبناء', en:'Children'},
    profileEdit:{ar:'تعديل', en:'Edit'},
    profileAddChild:{ar:'إضافة ابن/ابنة', en:'Add child'},
    profileKinship:{ar:'القرابة', en:'Kinship'},
    profileShare:{ar:'مشاركة كصورة', en:'Share as image'},
    profileCenter:{ar:'شجرتي من هنا', en:'Center on this person'},
    meViewFull:{ar:'الشجرة كاملة', en:'Full tree'},
    meViewExport:{ar:'صورة', en:'Image'},
    nasabLabel:{ar:'سلسلة النسب', en:'Full lineage'},
    nasabCopyBtn:{ar:'نسخ', en:'Copy'},
    nasabIbn:{ar:'بن', en:'ibn'},
    nasabBint:{ar:'بنت', en:'bint'},
    nasabCopied:{ar:'تم نسخ الاسم ✓', en:'Name copied ✓'},
    nasabCopyFail:{ar:'تعذّر النسخ', en:'Copy failed'},
    shareGenerating:{ar:'جارِ إنشاء الصورة…', en:'Creating image…'},
    shareDownloaded:{ar:'تم حفظ الصورة', en:'Image saved'},
    residenceLabel:{ar:'مكان الإقامة (اختياري)', en:'Place of residence (optional)'},
    residencePh:{ar:'مثال: القاهرة، مصر', en:'e.g. Cairo, Egypt'},
    bioLabel:{ar:'نبذة (اختياري)', en:'About (optional)'},
    bioPh:{ar:'قصة، مهنة، ذكرى…', en:'A story, profession, memory…'},
    photoLabel:{ar:'الصورة الشخصية (اختياري)', en:'Photo (optional)'},
    photoChoose:{ar:'اختيار صورة', en:'Choose photo'},
    photoRemove:{ar:'إزالة الصورة', en:'Remove photo'},
    photoUploading:{ar:'جارِ رفع الصورة…', en:'Uploading photo…'},
    photoUploadFail:{ar:'تعذّر رفع الصورة — تحقّق من الاتصال', en:'Photo upload failed — check your connection'},
    photoReadFail:{ar:'تعذّرت قراءة الصورة — جرّب صورة أخرى', en:'Couldn\'t read that image — try another'},
    keepAdding:{ar:'إضافة المزيد من الأبناء بعد الحفظ', en:'Keep adding more children after saving'},
    saveBtn:{ar:'حفظ', en:'Save'},
    addChildTitle:{ar:'إضافة ابن / ابنة', en:'Add child'},
    addSpouseTitle:{ar:'إضافة زوج / زوجة', en:'Add spouse'},
    editTitle:{ar:'تعديل البيانات', en:'Edit details'},
    moveLeftTitle:{ar:'نقل لليسار', en:'Move left'},
    moveRightTitle:{ar:'نقل لليمين', en:'Move right'},
    contextChild:{ar:'سيُضاف كابن/ابنة لـ «{name}»', en:'Will be added as a child of "{name}"'},
    childNeedsFather:{ar:'⚠️ أضف الأب (الزوج) أولاً لينسب الأبناء إليه', en:'⚠️ Add the father (husband) first so children are attributed to him'},
    contextSpouse:{ar:'سيُضاف كزوج/زوجة لـ «{name}»', en:'Will be added as a spouse of "{name}"'},
    contextEdit:{ar:'تعديل بيانات «{name}»', en:'Editing "{name}"'},
    deleteTitle:{ar:'حذف «{name}»؟', en:'Delete "{name}"?'},
    deleteWarnN:{ar:'سيتم أيضًا حذف {n} فرد من ذريته.', en:'This will also delete {n} of their descendants.'},
    deleteWarnNone:{ar:'لا توجد ذرية مرتبطة بهذا الفرد.', en:'No descendants are linked to this person.'},
    deleteCancel:{ar:'إلغاء', en:'Cancel'},
    deleteConfirm:{ar:'حذف نهائيًا', en:'Delete permanently'},
    resetTitle:{ar:'بدء شجرة جديدة؟', en:'Start a new tree?'},
    resetDesc:{ar:'سيتم حذف جميع بيانات الشجرة الحالية نهائيًا. يُنصح بتنزيل نسخة احتياطية أولاً.', en:'All current tree data will be permanently deleted. Downloading a backup first is recommended.'},
    resetConfirm:{ar:'حذف والبدء من جديد', en:'Delete and start over'},
    menuTitle:{ar:'خيارات', en:'Options'},
    menuDesc:{ar:'إدارة بيانات الشجرة', en:'Manage tree data'},
    menuImage:{ar:'📷 تصدير الشجرة كصورة', en:'📷 Export tree as image'},
    imgExporting:{ar:'جارِ تجهيز الصورة…', en:'Preparing image…'},
    viewTreeBtn:{ar:'🌳 عادية', en:'🌳 Tree'},
    viewFanBtn:{ar:'🌞 مروحية', en:'🌞 Fan'},
    fanHalf:{ar:'نصف دائرية', en:'Half'},
    fanFull:{ar:'دائرية', en:'Full'},
    fanCenter:{ar:'المركز', en:'Center'},
    fanReset:{ar:'🏠 الجذر', en:'🏠 Root'},
    fanPng:{ar:'صورة', en:'PNG'},
    fanPdf:{ar:'PDF', en:'PDF'},
    imgExportDone:{ar:'تم حفظ صورة الشجرة ✓', en:'Tree image saved ✓'},
    imgExportFail:{ar:'تعذّر تصدير الصورة — تحقّق من الاتصال', en:'Image export failed — check your connection'},
    menuExport:{ar:'⬇ تنزيل نسخة احتياطية', en:'⬇ Download backup'},
    menuImport:{ar:'⬆ استيراد نسخة', en:'⬆ Import a backup'},
    menuReset:{ar:'↺ بدء شجرة جديدة', en:'↺ Start a new tree'},
    menuHidden:{ar:'🧹 مراجعة الأفراد المخفيّين', en:'🧹 Review hidden people'},
    hiddenTitle:{ar:'الأفراد المخفيّون', en:'Hidden people'},
    hiddenDesc:{ar:'سجلات لا تظهر في الشجرة (بقايا استيراد قديم). «إظهار» تُعيدها للشجرة، و«حذف» تزيل المكرّر الفارغ نهائيًّا.', en:'Records not shown in the tree. “Show” restores one to the tree; “Delete” removes an empty duplicate permanently.'},
    hiddenUnder:{ar:'تحت', en:'under'},
    hiddenKids:{ar:'أبناء', en:'children'},
    hiddenShow:{ar:'إظهار', en:'Show'},
    hiddenDelete:{ar:'حذف', en:'Delete'},
    hiddenNone:{ar:'لا يوجد أفراد مخفيّون — كل الأفراد ظاهرون 🎉', en:'No hidden people — everyone is shown 🎉'},
    hiddenDelKids:{ar:'هذا السجل له أبناء سيُحذفون معه. متأكد؟', en:'This record has children who will be deleted too. Sure?'},
    todayTitle:{ar:'🎉 اليوم في العائلة', en:'🎉 Today in the family'},
    todaySectionToday:{ar:'اليوم', en:'Today'},
    todaySectionSoon:{ar:'قريبًا', en:'Coming up'},
    occBirthdayToday:{ar:'عيد ميلاده اليوم', en:'Birthday today'},
    occBirthdayTodayF:{ar:'عيد ميلادها اليوم', en:'Birthday today'},
    occMemorialToday:{ar:'ذكرى وفاته اليوم', en:'Anniversary today'},
    occMemorialTodayF:{ar:'ذكرى وفاتها اليوم', en:'Anniversary today'},
    occInDays:{ar:'بعد {n} يومًا', en:'in {n} days'},
    occTurning:{ar:'يُتمّ {n}', en:'turning {n}'},
    occYearsSince:{ar:'مرّت {n} سنة', en:'{n} years'},
    occMemorialTag:{ar:'رحمه الله', en:'In memory'},
    occGreetBtn:{ar:'🎉 هنّئ', en:'🎉 Greet'},
    occDuaBtn:{ar:'🤲 ادعُ له', en:'🤲 Pray'},
    greetBirthday:{ar:'كل عام و{name} بخير 🎉', en:'Happy birthday, {name} 🎉'},
    greetMemorial:{ar:'اللهم ارحم {name} وأسكنه فسيح جنّاتك 🤲', en:'In loving memory of {name} 🤲'},
    todayEmpty:{ar:'لا مناسبات قريبة — أضف تواريخ الميلاد لتظهر التذكيرات.', en:'No upcoming occasions — add birth dates to see reminders.'},
    todayNoneToday:{ar:'لا مناسبات اليوم — القادمة في الأسفل.', en:'Nothing today — upcoming ones are at the bottom.'},
    upcomingTitle:{ar:'🗓️ مناسبات قادمة', en:'🗓️ Upcoming occasions'},
    todayAddDates:{ar:'➕ أضف تواريخ', en:'➕ Add dates'},
    addDatesTitle:{ar:'➕ إضافة تواريخ الميلاد', en:'➕ Add birth dates'},
    addDatesDesc:{ar:'أفراد بلا تاريخ ميلاد — أدخل التاريخ ليُحفظ فورًا وتظهر تذكيراته.', en:'People with no birth date — set one and it saves instantly.'},
    addDatesNone:{ar:'كل الأفراد لديهم تاريخ ميلاد 🎉', en:'Everyone has a birth date 🎉'},
    cardStats:{ar:'الإحصاءات', en:'Statistics'},
    cardStatsSub:{ar:'أرقام العائلة في لمحة', en:'Your family at a glance'},
    statsTitle:{ar:'📊 إحصاءات العائلة', en:'📊 Family statistics'},
    statsTotal:{ar:'إجمالي الأفراد', en:'Total members'},
    statsMales:{ar:'ذكور', en:'Males'},
    statsFemales:{ar:'إناث', en:'Females'},
    statsLiving:{ar:'أحياء', en:'Living'},
    statsDeceased:{ar:'في ذمة الله', en:'Deceased'},
    statsGenerations:{ar:'الأجيال', en:'Generations'},
    statsMostChildren:{ar:'الأكثر أبناءً', en:'Most children'},
    statsOldest:{ar:'الأكبر سنًّا', en:'Oldest'},
    statsYoungest:{ar:'الأصغر سنًّا', en:'Youngest'},
    statsAvgAge:{ar:'متوسط الأعمار', en:'Average age'},
    statsTopCity:{ar:'المدينة الأكثر', en:'Top city'},
    statsWithBirth:{ar:'لديهم تاريخ ميلاد', en:'Have a birth date'},
    statsWithPhoto:{ar:'لديهم صورة', en:'Have a photo'},
    statsYearsVal:{ar:'{n} سنة', en:'{n} yrs'},
    statsChildrenVal:{ar:'{n} أبناء', en:'{n} children'},
    statsEmpty:{ar:'أضف أفرادًا لعرض الإحصاءات.', en:'Add members to see statistics.'},
    cardPlaces:{ar:'الأماكن', en:'Places'},
    cardPlacesSub:{ar:'العائلة حسب مدن الإقامة', en:'Family by city'},
    placesTitle:{ar:'📍 أماكن العائلة', en:'📍 Family places'},
    placesWithout:{ar:'بلا مكان إقامة', en:'No residence set'},
    placesAdd:{ar:'➕ أضف أماكن الإقامة', en:'➕ Add residences'},
    placesEmpty:{ar:'لا أماكن بعد — أضف أماكن إقامة الأفراد لتظهر هنا.', en:'No places yet — add residences to see them here.'},
    addResTitle:{ar:'➕ إضافة أماكن الإقامة', en:'➕ Add residences'},
    addResDesc:{ar:'أفراد بلا مكان إقامة — اكتب المدينة ليُحفظ فورًا.', en:'People with no residence — type a city to save it instantly.'},
    addResNone:{ar:'كل الأفراد لديهم مكان إقامة 🎉', en:'Everyone has a residence 🎉'},
    filterBtn:{ar:'⚙ تصفية متقدمة', en:'⚙ Advanced filter'},
    filterTitle:{ar:'🔍 بحث وتصفية', en:'🔍 Search & filter'},
    filterAllGens:{ar:'كل الأجيال', en:'All generations'},
    filterAllGenders:{ar:'كل الأنواع', en:'All genders'},
    filterAllStatus:{ar:'الكل (أحياء وراحلون)', en:'All (living & deceased)'},
    filterAllCities:{ar:'كل المدن', en:'All cities'},
    filterCount:{ar:'{n} نتيجة', en:'{n} results'},
    filterNoResults:{ar:'لا نتائج مطابقة.', en:'No matches.'},
    toastNameRequired:{ar:'يرجى إدخال الاسم', en:'Please enter a name'},
    toastSaved:{ar:'تم الحفظ بنجاح', en:'Saved successfully'},
    toastDeleted:{ar:'تم الحذف', en:'Deleted'},
    toastRootCreated:{ar:'تم إنشاء شجرة العائلة', en:'Family tree created'},
    toastBackup:{ar:'تم تنزيل النسخة الاحتياطية', en:'Backup downloaded'},
    toastImported:{ar:'تم استيراد البيانات بنجاح', en:'Data imported successfully'},
    toastImportError:{ar:'تعذر قراءة الملف — تأكد أنه نسخة احتياطية صحيحة', en:'Could not read the file — make sure it\'s a valid backup'},
    rootBadge:{ar:'الجذر', en:'Root'},
    familyPrefix:{ar:'عائلة ', en:''},
    familySuffix:{ar:'', en:' Family'},
    errBadInvite:{ar:'رابط الدعوة غير صحيح أو انتهت صلاحيته', en:'The invite link is invalid or has expired'},
    errJoinFailed:{ar:'تعذّر الانضمام — تحقّق من الرابط والاتصال', en:'Join failed — check the link and your connection'},
    myFamiliesTitle:{ar:'عائلاتي', en:'My families'},
    createFamilyBtn:{ar:'إنشاء عائلة جديدة', en:'Create a new family'},
    joinFamilyBtn:{ar:'الانضمام برابط دعوة', en:'Join via invite link'},
    role_owner:{ar:'مالك', en:'Owner'}, role_editor:{ar:'محرِّر', en:'Editor'}, role_viewer:{ar:'مشاهد', en:'Viewer'},
    familyNameArLabel:{ar:'اسم العائلة (عربي)', en:'Family name (Arabic)'},
    familyNameEnLabel:{ar:'اسم العائلة (إنجليزي)', en:'Family name (English)'},
    inviteLinkLabel:{ar:'رابط الدعوة', en:'Invite link'},
    inviteLinkPlaceholder:{ar:'الصق رابط الدعوة هنا', en:'Paste the invite link here'},
    creatingFamily:{ar:'جارِ إنشاء العائلة…', en:'Creating family…'},
    joiningFamily:{ar:'جارِ الانضمام…', en:'Joining…'},
    reloadingTree:{ar:'جارِ تحديث الشجرة…', en:'Refreshing the tree…'},
    menuInvite:{ar:'➕ دعوة فرد للعائلة', en:'➕ Invite a family member'},
    inviteCopied:{ar:'تم نسخ رابط الدعوة', en:'Invite link copied'},
    // ── Family link protocol (project 2) ──────────────────────────────────
    linkOwnerOnly:{ar:'الربط بعائلة أخرى متاح لمالك الشجرة فقط', en:'Only the tree owner can link to another family'},
    linkRequestCopied:{ar:'نُسخ رابط طلب الربط — أرسله لمالك العائلة الأخرى', en:'Link request copied — send it to the other family\'s owner'},
    linkRequestFail:{ar:'تعذّر إنشاء طلب الربط', en:'Could not create the link request'},
    linkApproved:{ar:'تمّ الربط ✓', en:'Linked ✓'},
    linkApproveFail:{ar:'تعذّرت الموافقة على الربط', en:'Could not approve the link'},
    linkRevoked:{ar:'أُلغي الربط', en:'Link removed'},
    linkRevokeFail:{ar:'تعذّر إلغاء الربط', en:'Could not remove the link'},
    linkToFamilyBtn:{ar:'ربط بعائلة أخرى', en:'Link to another family'},
    linkedToFamily:{ar:'مرتبط بعائلة', en:'Linked to family'},
    linkRevokeBtn:{ar:'إلغاء', en:'Unlink'},
    linkRevokeConfirm:{ar:'إلغاء هذا الربط؟', en:'Remove this link?'},
    linkReqNotFound:{ar:'طلب الربط غير موجود أو انتهى', en:'Link request not found or expired'},
    linkSameTree:{ar:'هذا الطلب من شجرتك نفسها', en:'This request is from your own tree'},
    linkApproveTitle:{ar:'طلب ربط عائلة', en:'Family link request'},
    linkApproveIntro:{ar:'عائلة «{family}» تطلب ربط «{name}» بشخص في شجرتك. اختر الشخص المقابل:', en:'Family "{family}" asks to link "{name}" to someone in your tree. Pick the matching person:'},
    linkPickPerson:{ar:'ابحث عن الشخص المقابل…', en:'Search for the matching person…'},
    linkConfirm:{ar:'ربط «{y}» في شجرتك بـ«{x}» في العائلة الأخرى؟', en:'Link "{y}" in your tree to "{x}" in the other family?'},
    linkViewBtn:{ar:'عرض الشجرة', en:'View tree'},
    linkViewGone:{ar:'لم يعد متاحاً — ربما أُلغي الربط من الطرف الآخر', en:'No longer available — the link may have been removed by the other side'},
    linkViewOffline:{ar:'تعذّر التحميل — تحقّق من اتصالك وأعد المحاولة', en:'Couldn\'t load — check your connection and try again'},
    linkRevokePartial:{ar:'أُزيل الرابط، لكن تعذّر إلغاء وصول الطرف الآخر بالكامل — أعد المحاولة', en:'Link removed, but the other family\'s access could not be fully revoked — try again'},
    linkReqDeleteFail:{ar:'تعذّر حذف الطلب', en:'Could not delete the request'},
    viewerRevokeFail:{ar:'تعذّر إلغاء الوصول', en:'Could not revoke access'},
    linksMgrTitle:{ar:'إدارة روابط العائلة', en:'Family links'},
    linksMgrLoading:{ar:'جارِ التحميل…', en:'Loading…'},
    linksMgrError:{ar:'تعذّر التحميل', en:'Could not load'},
    linksMgrRequestsH:{ar:'طلبات ربط معلّقة', en:'Pending link requests'},
    linksMgrViewersH:{ar:'من يمكنه رؤية شجرتك', en:'Who can view your tree'},
    linksMgrNoRequests:{ar:'لا طلبات معلّقة', en:'No pending requests'},
    linksMgrNoViewers:{ar:'لا أحد يرى شجرتك', en:'No one can view your tree'},
    linkReqCancel:{ar:'إلغاء الطلب', en:'Cancel'},
    linkReqCancelConfirm:{ar:'إلغاء هذا الطلب المعلّق؟', en:'Cancel this pending request?'},
    linkedFamilyGeneric:{ar:'عائلة مرتبطة', en:'A linked family'},
    viewerRevokeBtn:{ar:'إلغاء الوصول', en:'Revoke'},
    viewerRevokeConfirm:{ar:'إلغاء وصول هذه العائلة لرؤية شجرتك؟', en:'Revoke this family\'s access to view your tree?'},
    linkedFamiliesTitle:{ar:'العائلات المرتبطة', en:'Linked families'},
    linkedFamiliesCount:{ar:'{n} فرد مرتبط', en:'{n} linked'},
    // ── cloud.js i18n migration ───────────────────────────────────────────
    loadingText:{ar:'جارِ التحميل…', en:'Loading…'},
    unknownShort:{ar:'؟', en:'?'},
    // auth errors
    authErrInvalidEmail:{ar:'صيغة البريد الإلكتروني غير صحيحة', en:'Invalid email format'},
    authErrUserNotFound:{ar:'لا يوجد حساب بهذا البريد', en:'No account with this email'},
    authErrWrongPassword:{ar:'كلمة المرور غير صحيحة', en:'Incorrect password'},
    authErrInvalidCredential:{ar:'البريد أو كلمة المرور غير صحيحة', en:'Email or password is incorrect'},
    authErrEmailInUse:{ar:'هذا البريد مستخدم بالفعل — جرّب تسجيل الدخول', en:'This email is already in use — try signing in'},
    authErrWeakPassword:{ar:'كلمة المرور ضعيفة جدًا (6 أحرف على الأقل)', en:'Password is too weak (at least 6 characters)'},
    authErrNetwork:{ar:'تعذّر الاتصال بالإنترنت', en:'Could not connect to the internet'},
    authErrTooManyRequests:{ar:'محاولات كثيرة — انتظر قليلاً ثم أعد المحاولة', en:'Too many attempts — wait a moment and try again'},
    authErrPermission:{ar:'ليست لديك صلاحية لهذا الإجراء', en:'You don\'t have permission for this action'},
    authErrUnavailable:{ar:'تعذّر الاتصال بالخادم — تحقّق من الإنترنت وأعد المحاولة', en:'Could not reach the server — check your connection and try again'},
    authErrDeadline:{ar:'انتهت مهلة الاتصال — أعد المحاولة', en:'Connection timed out — try again'},
    authErrNotFound:{ar:'العنصر المطلوب غير موجود', en:'The requested item was not found'},
    authErrGeneric:{ar:'حدث خطأ غير متوقّع — أعد المحاولة، وإن استمر تواصل مع الدعم', en:'An unexpected error occurred — try again, and contact support if it persists'},
    authBtnLogin:{ar:'دخول', en:'Sign in'},
    authBtnCreateFamily:{ar:'إنشاء الحساب والعائلة', en:'Create account & family'},
    authBtnCreateJoin:{ar:'إنشاء الحساب والانضمام', en:'Create account & join'},
    authErrNeedEmailPass:{ar:'يرجى إدخال البريد وكلمة المرور', en:'Please enter your email and password'},
    authErrNoFamily:{ar:'تعذّر العثور على عائلة مرتبطة بحسابك. تواصل مع الدعم.', en:'Could not find a family linked to your account. Contact support.'},
    authErrLoadAccount:{ar:'تعذّر تحميل بيانات الحساب: ', en:'Could not load account data: '},
    authSplashOpening:{ar:'جارِ فتح الشجرة…', en:'Opening your tree…'},
    authRetryBtn:{ar:'إعادة المحاولة', en:'Try again'},
    authSwitchAccount:{ar:'تسجيل الدخول بحساب آخر', en:'Sign in with another account'},
    authErrMisconfigured:{ar:'إعدادات التطبيق غير صحيحة — تواصل مع مدير التطبيق', en:'App is misconfigured — contact the app admin'},
    authBootTimeout:{ar:'استغرق الاتصال وقتًا أطول من المعتاد — تحقّق من الإنترنت وأعد المحاولة', en:'Connection is taking longer than usual — check your internet and try again'},
    // activity log + action labels
    activityTitle:{ar:'📋 سجل النشاط', en:'📋 Activity log'},
    activityEmpty:{ar:'لا يوجد نشاط اليوم.', en:'No activity today.'},
    activityError:{ar:'تعذّر تحميل السجل.', en:'Could not load the log.'},
    actAdd:{ar:'أضاف', en:'added'},
    actEdit:{ar:'عدّل', en:'edited'},
    actDelete:{ar:'حذف', en:'deleted'},
    actLogin:{ar:'سجّل الدخول', en:'signed in'},
    actJoin:{ar:'انضم للعائلة', en:'joined the family'},
    actCreateFamily:{ar:'أنشأ العائلة', en:'created the family'},
    // relative time
    timeNow:{ar:'الآن', en:'just now'},
    timeMinutes:{ar:'منذ {n} دقيقة', en:'{n} min ago'},
    timeHours:{ar:'منذ {n} ساعة', en:'{n} h ago'},
    timeDays:{ar:'منذ {n} يوم', en:'{n} d ago'},
    // members sheet
    membersTitle:{ar:'👥 أفراد العائلة', en:'👥 Family members'},
    memberRoleOwner:{ar:'مالك', en:'Owner'},
    memberRoleViewer:{ar:'مشاهدة فقط', en:'Viewer'},
    memberRoleEditor:{ar:'محرِّر', en:'Editor'},
    memberYou:{ar:'أنت', en:'You'},
    memberDemote:{ar:'تخفيض لمشاهد', en:'Demote to viewer'},
    memberPromote:{ar:'ترقية لمحرِّر', en:'Promote to editor'},
    memberRemove:{ar:'إزالة من العائلة', en:'Remove from family'},
    memberRoleChangeFail:{ar:'تعذّر تغيير الصلاحية.', en:'Could not change the role.'},
    memberRemoveConfirm:{ar:'إزالة هذا الفرد من العائلة؟ لن يعود بإمكانه رؤية الشجرة.', en:'Remove this member from the family? They will no longer be able to view the tree.'},
    memberRemoveFail:{ar:'تعذّر إزالة العضو.', en:'Could not remove the member.'},
    membersError:{ar:'تعذّر تحميل القائمة.', en:'Could not load the list.'},
    // moment types
    momentTypeNews:{ar:'خبر', en:'News'},
    momentTypeBirth:{ar:'مولود', en:'Birth'},
    momentTypeMarriage:{ar:'زواج', en:'Marriage'},
    momentTypeGraduation:{ar:'تخرّج', en:'Graduation'},
    momentTypeTravel:{ar:'سفر', en:'Travel'},
    momentTypeAchievement:{ar:'إنجاز', en:'Achievement'},
    momentTypeMemorial:{ar:'في ذمة الله', en:'In memoriam'},
    // write-error helper
    writeErrRulesHint:{ar:' — تأكد من تحديث قواعد الأمان (Firestore Rules).', en:' — make sure the security rules (Firestore Rules) are updated.'},
    writeErrOffline:{ar:'تعذّر الاتصال — تحقّق من الإنترنت وحاول مجدداً.', en:'Could not connect — check your internet and try again.'},
    writeErrRetry:{ar:'، حاول مرة أخرى.', en:' — please try again.'},
    // moments feed + reactions/comments
    momentsEmpty:{ar:'لا توجد لحظات بعد — كن أول من يشارك خبرًا مع العائلة!', en:'No moments yet — be the first to share news with the family!'},
    momentsError:{ar:'تعذّر تحميل اللحظات.', en:'Could not load moments.'},
    commentPlaceholder:{ar:'أضف تعليقًا…', en:'Add a comment…'},
    commentSend:{ar:'إرسال', en:'Send'},
    momentDeleteConfirm:{ar:'حذف هذه اللحظة؟', en:'Delete this moment?'},
    momentDeleteFail:{ar:'تعذّر الحذف', en:'Could not delete'},
    reactLoadFail:{ar:'تعذّر تحميل التفاعلات', en:'Could not load reactions'},
    commentsError:{ar:'تعذّر تحميل التعليقات.', en:'Could not load comments.'},
    commentDelete:{ar:'حذف', en:'Delete'},
    commentDeleteFail:{ar:'تعذّر حذف التعليق', en:'Could not delete the comment'},
    needSignIn:{ar:'يجب تسجيل الدخول أولاً', en:'You must sign in first'},
    reactFail:{ar:'تعذّر تسجيل التفاعل', en:'Could not save your reaction'},
    commentAddFail:{ar:'تعذّر إضافة التعليق', en:'Could not add the comment'},
    momentNeedContent:{ar:'اكتب شيئًا أو أضف صورة أولاً', en:'Write something or add a photo first'},
    momentPhotoUploadFail:{ar:'تعذّر رفع صورة اللحظة', en:'Could not upload the moment photo'},
    momentPostFail:{ar:'تعذّر النشر', en:'Could not post'},
    // cloud sync + account sheet
    syncTooLarge:{ar:'حجم بيانات الشجرة كبير جدًا للمزامنة السحابية — قد تحتاج لتقليل حجم الصور أو عدد الأفراد. تم الحفظ محليًا فقط.', en:'The tree data is too large for cloud sync — you may need to reduce photo sizes or the number of people. Saved locally only.'},
    syncFail:{ar:'تعذّرت مزامنة التغيير مع السحابة (صلاحيات أو مستند مفقود) — تم الحفظ محليًا فقط. تواصل مع مالك العائلة.', en:'Could not sync the change to the cloud (permissions or missing document) — saved locally only. Contact the family owner.'},
    accountTitle:{ar:'المزامنة السحابية', en:'Cloud sync'},
    accountRoleOwner:{ar:'مالك العائلة', en:'Family owner'},
    accountSignedInAs:{ar:'مسجّل الدخول باسم: ', en:'Signed in as: '},
    accountSignout:{ar:'تسجيل الخروج', en:'Sign out'},
    linkViewBannerPrefix:{ar:'عرض: عائلة', en:'Viewing: family'},
    linkViewReadonly:{ar:'قراءة فقط', en:'read-only'},
    linkViewBack:{ar:'رجوع لشجرتي', en:'Back to my tree'},
    joinCodePh:{ar:'الصق رابط الدعوة هنا', en:'Paste the invite link here'},
    inviteShareHint:{ar:'لدعوة أحد أفراد العائلة، أنشئ رابط دعوة وأرسله له', en:'To add a family member, generate an invite link and send it to them'},
    errNoMembership:{ar:'حسابك ليس عضوًا في هذه العائلة. اطلب رابط دعوة من مالك الشجرة.', en:'Your account is not a member of this family. Ask the tree owner for an invite link.'},
    errSwitchConnection:{ar:'تعذّر الوصول لهذه العائلة — تحقّق من اتصال الإنترنت وحاول مرة أخرى.', en:'Couldn’t reach this family — check your connection and try again.'},
    themeDark:{ar:'الوضع الداكن', en:'Dark mode'},
    themeLight:{ar:'الوضع الفاتح', en:'Light mode'},
    navHome:{ar:'الرئيسية', en:'Home'},
    navTree:{ar:'الشجرة', en:'Tree'},
    navKinship:{ar:'القرابة', en:'Kinship'},
    navActivity:{ar:'السجل', en:'Activity'},
    navMoments:{ar:'اللحظات', en:'Moments'},
    navSettings:{ar:'إعدادات', en:'Settings'},
    immersiveOn:{ar:'ملء الشاشة', en:'Full screen'},
    immersiveOff:{ar:'إنهاء ملء الشاشة', en:'Exit full screen'},
    firstNameLabel:{ar:'الاسم الأول *', en:'First name *'},
    firstNamePh:{ar:'مثال: خالد', en:'e.g. Khaled'},
    fullNamePreview:{ar:'الاسم الكامل:', en:'Full name:'},
    kinshipMenu:{ar:'🔗 حاسبة القرابة', en:'🔗 Relationship finder'},
    kinshipPick1:{ar:'اختر الشخص الأول من الشجرة', en:'Tap the first person on the tree'},
    kinshipPick2:{ar:'اختر الشخص الثاني', en:'Tap the second person'},
    kinshipCancel:{ar:'إلغاء', en:'Cancel'},
    kinshipTitle:{ar:'القرابة', en:'Relationship'},
    kinshipConnector:{ar:'قرابة', en:'relationship'},
    kinshipTo:{ar:'لـ', en:'to'},
    kinshipClose:{ar:'إغلاق', en:'Close'},
    kinLightBtn:{ar:'✨ إضاءة المسار على الشجرة', en:'✨ Light the path on the tree'},
    kinPathBar:{ar:'⚡ مسار القرابة مُضيء ({n} أفراد)', en:'⚡ Relationship path lit ({n} people)'},
    kinPathClear:{ar:'إطفاء الإضاءة', en:'Turn off'},
    unnamedFamily:{ar:'عائلتي', en:'My family'},
    homeSectionsEyebrow:{ar:'أقسام العائلة', en:'Sections'},
    cardTree:{ar:'الشجرة', en:'Tree'},
    cardTreeSub:{ar:'استعرض النسب كاملاً', en:'Browse the full lineage'},
    cardFeed:{ar:'اللحظات', en:'Moments'},
    cardFeedSub:{ar:'أخبار العائلة وأحداثها', en:'Family news and events'},
    cardActivity:{ar:'السجل', en:'Activity'},
    cardActivitySub:{ar:'نشاط العائلة اليوم', en:"Today's family activity"},
    cardMembers:{ar:'الأعضاء', en:'Members'},
    cardMembersSub:{ar:'إدارة صلاحيات الأفراد', en:'Manage member permissions'},
    searchPlaceholder:{ar:'🔍 ابحث عن فرد بالاسم…', en:'🔍 Search a person by name…'},
    searchNoResults:{ar:'لا توجد نتائج', en:'No matches'},
    personNotShown:{ar:'هذا الشخص غير ظاهر في الشجرة (قد يكون غير مرتبط) — أخبرني لأساعدك', en:'This person is not shown on the tree (may be disconnected)'},
    statPhotos:{ar:'صورة', en:'Photos'},
    completionTitle:{ar:'اكتمال الملفات', en:'Profile completeness'},
    completionHintMissingPhoto:{ar:'«{name}» بلا صورة', en:'"{name}" has no photo'},
    completionHintMissingBirth:{ar:'«{name}» بلا تاريخ ميلاد', en:'"{name}" has no birth date'},
    completionHintDone:{ar:'أحسنت! جميع البيانات مكتملة', en:'Great! All info is complete'},
    completionHintEmpty:{ar:'أضف أول فرد لتبدأ رحلة اكتمال الشجرة', en:'Add your first person to start tracking completeness'},
    completionOpen:{ar:'عرض ما ينقص', en:'See what\'s missing'},
    completionIntro:{ar:'اضغط على أي اسم للانتقال إليه وإكمال بياناته.', en:'Tap any name to jump to them and fill in their details.'},
    completionAllDone:{ar:'ما شاء الله — كل البيانات مكتملة!', en:'All done — every profile is complete!'},
    completionFieldNameEn:{ar:'بلا اسم إنجليزي', en:'Missing English name'},
    completionFieldBirthDate:{ar:'بلا تاريخ ميلاد', en:'Missing birth date'},
    completionFieldPhoto:{ar:'بلا صورة', en:'Missing photo'},
    dupTitle:{ar:'تكرارات محتملة', en:'Possible duplicates'},
    dupIntro:{ar:'أشخاص يحملون نفس الاسم وسلسلة النسب — قد يكونون مُدخَلين مرتين. اضغط على أي اسم لمراجعته وحذف الزائد يدوياً.', en:'People sharing the same name and lineage — possibly entered twice. Tap a name to review and delete the extra manually.'},
    dupNone:{ar:'لا تكرارات — شجرتك نظيفة', en:'No duplicates — your tree is clean'},
    dupCtaLabel:{ar:'كشف التكرارات', en:'Find duplicates'},
    dupNoneShort:{ar:'لا شيء', en:'None'},
    chartGender:{ar:'الذكور والإناث', en:'Male / Female'},
    chartGenerations:{ar:'توزيع الأجيال', en:'By generation'},
    chartAges:{ar:'الأعمار (الأحياء)', en:'Ages (living)'},
    chartCities:{ar:'أكثر المدن', en:'Top cities'},
    ageB012:{ar:'أطفال', en:'Children'},
    ageB1319:{ar:'مراهقون', en:'Teens'},
    ageB2039:{ar:'شباب', en:'20–39'},
    ageB4059:{ar:'كهول', en:'40–59'},
    ageB60:{ar:'كبار السن', en:'60+'},
    timelineTitle:{ar:'الخط الزمني للعائلة', en:'Family timeline'},
    timelineCtaLabel:{ar:'الخط الزمني للعائلة', en:'Family timeline'},
    timelineEmpty:{ar:'أضف تواريخ الميلاد والوفاة لتظهر قصة العائلة عبر الزمن.', en:'Add birth and death dates to see the family story across the years.'},
    tlBorn:{ar:'وُلد', en:'born'},
    tlBornF:{ar:'وُلدت', en:'born'},
    tlDied:{ar:'في ذمة الله', en:'passed away'},
    tlDiedF:{ar:'في ذمة الله', en:'passed away'},
    comingSoon:{ar:'قريباً', en:'Coming soon'},
    settingsTitle:{ar:'الإعدادات', en:'Settings'},
    setAppearance:{ar:'المظهر واللغة', en:'Appearance & language'},
    setFamily:{ar:'العائلة', en:'Family'},
    setLang:{ar:'اللغة', en:'Language'},
    setDark:{ar:'الوضع الداكن', en:'Dark mode'},
    setLight:{ar:'فاتح', en:'Light'},
    setDarkOpt:{ar:'داكن', en:'Dark'},
    setAuto:{ar:'تلقائي', en:'Auto'},
    setFont:{ar:'حجم الخط', en:'Font size'},
    fontSm:{ar:'صغير', en:'Small'},
    fontMd:{ar:'متوسط', en:'Medium'},
    fontLg:{ar:'كبير', en:'Large'},
    setOccTz:{ar:'توقيت المناسبات', en:'Occasions timezone'},
    setFamilyName:{ar:'اسم العائلة', en:'Family name'},
    setInvite:{ar:'دعوة فرد للعائلة', en:'Invite a family member'},
    setMembers:{ar:'أفراد العائلة', en:'Family members'},
    setInstall:{ar:'تثبيت التطبيق', en:'Install app'},
    setApp:{ar:'التطبيق', en:'App'},
    installReady:{ar:'ثبّت على جهازك', en:'Add to your device'},
    installIosTitle:{ar:'التثبيت على iPhone/iPad', en:'Install on iPhone/iPad'},
    installIosSteps:{ar:'من متصفح Safari: اضغط زر المشاركة ⬆︎ ثم اختر «إضافة إلى الشاشة الرئيسية».', en:'In Safari: tap the Share button ⬆︎, then choose “Add to Home Screen”.'},
    installMenuTitle:{ar:'تثبيت التطبيق', en:'Install the app'},
    installMenuSteps:{ar:'من قائمة المتصفح (⋮) اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».', en:'From your browser menu (⋮), choose “Install app” or “Add to Home Screen”.'},
    installDone:{ar:'التطبيق مُثبَّت على جهازك ✓', en:'App installed on your device ✓'},
    setSignout:{ar:'تسجيل الخروج', en:'Sign out'}
  };
  var genLabelsMap = {
    ar:["الجيل الأول","الجيل الثاني","الجيل الثالث","الجيل الرابع","الجيل الخامس","الجيل السادس","الجيل السابع","الجيل الثامن"],
    en:["Generation 1","Generation 2","Generation 3","Generation 4","Generation 5","Generation 6","Generation 7","Generation 8"]
  };

  function t(key){
    var entry = I18N[key];
    if(!entry) return key;
    var v = entry[state.lang];
    return v !== undefined ? v : key;
  }
  function tf(key, vars){
    var s = t(key);
    Object.keys(vars||{}).forEach(function(k){ s = s.replace('{'+k+'}', vars[k]); });
    return s;
  }
  // Expose translation to the cloud.js ES module (which can't see this IIFE scope).
  window.__ftT = t; window.__ftTf = tf;
  window.__ftToast = function(m){ toast(m); };   // cloud.js (ES module) can't see this IIFE scope
  function genLabel(depth){
    var arr = genLabelsMap[state.lang];
    return arr[depth] || (t('statGenerations') + ' ' + (depth+1));
  }
  function ageText(n){
    if(state.lang === 'ar'){
      if(n < 1) return 'أقل من سنة';
      if(n === 1) return 'سنة واحدة';
      if(n === 2) return 'سنتان';
      if(n >= 3 && n <= 10) return n + ' سنوات';
      return n + ' سنة';
    }
    return n + (n === 1 ? ' year' : ' years');
  }

  /* ============== Theme ============== */
  function ftReadTheme(){ try { return localStorage.getItem('ft_theme') || 'auto'; } catch(e){ return 'auto'; } }
  function ftPrefersDark(){ return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches; }
  function ftResolveDark(mode){ return mode === 'dark' || (mode === 'auto' && ftPrefersDark()); }
  function applyTheme(mode){
    var m = (mode === 'light' || mode === 'dark') ? mode : 'auto';
    document.documentElement.classList.toggle('dark', ftResolveDark(m));
    try { localStorage.setItem('ft_theme', m); } catch(e){}
    var btn = document.getElementById('themeBtn');
    if(btn){ btn.textContent = ftResolveDark(m) ? '☀' : '☾'; btn.title = t(ftResolveDark(m) ? 'themeLight' : 'themeDark'); }
  }
  window.__ftApplyTheme = applyTheme;
  // Re-resolve on OS change while in 'auto'
  if(window.matchMedia){
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function(){
      if(ftReadTheme() === 'auto') applyTheme('auto');
    });
  }

  /* ============== State ============== */
  var STORAGE_BASE = "family-tree:data";
  var STORAGE_KEY = STORAGE_BASE;   // becomes per-tree once the active tree is known
  // Point the local store at a specific tree's slot and reload. Called by cloud.js
  // on auth-load and on family switch, so each tree keeps its own offline copy.
  window.__ftSetActiveTree = function(treeId){
    if(!treeId) return;
    var newKey = STORAGE_BASE + ':' + treeId;
    try{
      // One-time migration of the legacy shared slot into this tree's slot.
      if(!localStorage.getItem(newKey) && localStorage.getItem(STORAGE_BASE)){
        localStorage.setItem(newKey, localStorage.getItem(STORAGE_BASE));
        localStorage.removeItem(STORAGE_BASE);
      }
    }catch(e){}
    STORAGE_KEY = newKey;
    load();     // reload state from this tree's local slot (cloud snapshot will refine)
    render();
    if(window.__ftRenderHome) window.__ftRenderHome();
  };
  var state = { rootId: null, familyName: "", people: {}, lang: 'ar' };
  // When non-null, we are viewing ANOTHER tree read-only; the user's real state is
  // parked in linkedView.savedState and must never be written over or persisted.
  var linkedView = null;
  // The lit relationship path: a Set of person ids on the A→…→B blood chain, so
  // the tree render + drawLinks glow those cards and their connectors. null = off.
  // litEnds holds [A, B] (the two chosen people) for a stronger endpoint halo.
  var litPath = null;
  var litEnds = null;
  var zoom = 1;
  var saveTimer = null;
  var pendingPhoto = null;

  function uid(){ return 'p_' + Math.random().toString(36).slice(2,10) + Date.now().toString(36).slice(-4); }

  function newPerson(name, gender, parentId){
    return { id: uid(), name: name, gender: gender, parentId: parentId || null,
      spouseIds: [], childrenIds: [], collapsed: false,
      birthDate: null, deathDate: null, deceased: false, residence: '', bio: '', photo: null };
  }

  function migratePerson(p){
    if(p.birthDate === undefined) p.birthDate = null;
    if(p.deathDate === undefined) p.deathDate = null;
    if(p.residence === undefined) p.residence = '';
    if(p.bio === undefined) p.bio = '';
    if(p.deceased === undefined) p.deceased = false;
    if(p.photo === undefined) p.photo = null;
    return p;
  }

  /* One-time migration: legacy single-string names -> {ar,en} own-segments.
     Two-pass so a child's stripping of the father's name always uses the
     father's OLD (pre-migration) full name, regardless of processing order.
     Idempotent: any person whose name is already an object is left alone. */
  /* Add an English name alongside the existing Arabic. The stored Arabic name is
     the full nasab as typed and is kept EXACTLY as-is (no stripping) — the English
     is a transliteration suggestion the user can edit. Idempotent (skips objects). */
  function migrateNames(state){
    var ppl = state.people || {};
    Object.keys(ppl).forEach(function(id){
      var p = ppl[id];
      if(typeof p.name === 'string') p.name = { ar: p.name, en: (window.ftTranslit ? window.ftTranslit(p.name) : p.name) };
    });
    if(typeof state.familyName === 'string') state.familyName = { ar: state.familyName, en: (window.ftTranslit ? window.ftTranslit(state.familyName) : state.familyName) };
  }

  /* ============== Persistence ============== */
  function scheduleSave(){ if(linkedView) return; clearTimeout(saveTimer); saveTimer = setTimeout(save, 350); }

  function save(){
    if(linkedView) return;   // never persist/sync another tree over the user's own
    try{
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      hideStorageWarn();
    }catch(e){ showStorageWarn(); }
    if(window.__ftCloud && window.__ftCloud.onLocalSave) window.__ftCloud.onLocalSave(state);
  }

  function load(){
    try{
      var raw = localStorage.getItem(STORAGE_KEY);
      if(raw){
        var parsed = JSON.parse(raw);
        if(parsed && parsed.people){
          state = parsed;
          state.lang = state.lang || 'ar';
          Object.keys(state.people).forEach(function(id){ migratePerson(state.people[id]); });
          migrateNames(state);
        }
      }
    }catch(e){ showStorageWarn(); }
    afterLoad();
  }

  /* Bridge for the Firebase cloud-sync module (loaded separately). It calls this
     when a remote update arrives; we don't re-push it back up (avoids echo loops). */
  window.__ftApplyRemote = function(remoteState){
    if(!remoteState || !remoteState.people) return;
    // Viewing another tree: don't clobber it with the user's own snapshot — stash
    // the latest so __ftExitLinkedView restores the freshest version.
    if(linkedView){ linkedView.savedState = remoteState; return; }
    state = remoteState;
    state.lang = state.lang || 'ar';
    Object.keys(state.people).forEach(function(id){ migratePerson(state.people[id]); });
    migrateNames(state);
    try{ localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }catch(e){}
    applyLang(); render();
  };
  window.__ftGetState = function(){ return state; };
  window.__ftFamLabel = function(o){ return famLabel(o); };   // for the cloud.js links-manager sheet
  window.__ftResizeImage = resizeImage;
  window.__ftEscapeHtml = escapeHtml;
  window.__ftTimeAgo = function(dateObj){
    if(!dateObj) return '';
    var diffSec = Math.round((Date.now() - dateObj.getTime())/1000);
    if(diffSec < 60) return 'الآن';
    var m = Math.round(diffSec/60); if(m < 60) return 'منذ ' + m + ' دقيقة';
    var h = Math.round(m/60); if(h < 24) return 'منذ ' + h + ' ساعة';
    var d = Math.round(h/24); return 'منذ ' + d + ' يوم';
  };

  /* Edit permission (true = local-only or owner/editor; false = viewer / read-only).
     Set by the cloud module after it resolves the signed-in user's role. */
  var canEditCloud = true;
  window.__ftSetEditable = function(val){
    // While viewing another tree read-only, never re-enable editing (the hourly auth
    // refresh re-calls this). Stash the intended value so exit restores it.
    if(linkedView){ linkedView.savedCanEdit = !!val; return; }
    canEditCloud = !!val; render();
  };
  window.__ftInLinkedView = function(){ return !!linkedView; };

  /* Linked-view (project 3a): render ANOTHER tree read-only without touching this
     user's state, localStorage, or cloud. save()/scheduleSave() are no-ops while
     active, and an incoming own-tree snapshot is stashed (not applied) until exit. */
  window.__ftEnterLinkedView = function(viewState, meta){
    if(linkedView) return;
    // Resolve the banner DOM FIRST — if a stale cached index.html lacks it, bail
    // before committing linkedView/state so we can never get stuck in a bannerless,
    // save-disabled isolated view with no way out.
    var bar = document.getElementById('linkedViewBar'),
        labelEl = document.getElementById('linkedViewLabel'),
        backEl = document.getElementById('linkedViewBack');
    if(!bar || !labelEl || !backEl || !viewState || !viewState.people){ console.error('linkedView unavailable (DOM or data missing)'); alert(t('linkViewGone')); return; }
    linkedView = { savedState: state, savedCanEdit: canEditCloud, meta: meta || {} };
    state = viewState; state.lang = state.lang || 'ar';
    Object.keys(state.people).forEach(function(id){ migratePerson(state.people[id]); });
    migrateNames(state);
    canEditCloud = false;
    var fam = state.familyName;
    var label = (fam && (fam[state.lang] || fam.ar || fam.en)) || t('unnamedFamily');
    labelEl.textContent = t('linkViewBannerPrefix') + ' «' + label + '» — ' + t('linkViewReadonly');
    backEl.textContent = '‹ ' + t('linkViewBack');
    bar.style.display = 'flex';
    applyLang(); render();
    if(window.__ftShowTab) window.__ftShowTab('tree');
    if(meta && meta.focusPersonId && state.people[meta.focusPersonId]) focusPerson(meta.focusPersonId);
  };
  window.__ftExitLinkedView = function(){
    if(!linkedView) return;
    var saved = linkedView;
    linkedView = null;
    var bar = document.getElementById('linkedViewBar'); if(bar) bar.style.display = 'none';
    canEditCloud = saved.savedCanEdit;
    state = saved.savedState;
    // The stash may hold a raw snapshot that arrived during the view (it bypassed
    // __ftApplyRemote's migration) — migrate before rendering so names stay {ar,en}.
    if(state && state.people){
      Object.keys(state.people).forEach(function(id){ migratePerson(state.people[id]); });
      migrateNames(state);
    }
    applyLang(); render();
  };

  function showStorageWarn(){ var w = document.getElementById('storageWarn'); w.textContent = t('storageWarn'); w.style.display = 'block'; }
  function hideStorageWarn(){ document.getElementById('storageWarn').style.display = 'none'; }

  function afterLoad(){
    applyLang(); render();
    applyTheme(ftReadTheme());
    applyFontScale(ftReadFontScale());
  }

  /* ============== Language ============== */
  function applyLang(){
    var html = document.getElementById('htmlRoot');
    html.setAttribute('lang', state.lang);
    html.setAttribute('dir', state.lang === 'ar' ? 'rtl' : 'ltr');
    var wasDark = html.classList.contains('dark');
    html.className = state.lang === 'en' ? 'lang-en' : '';
    if(wasDark) html.classList.add('dark');
    document.getElementById('langBtn').textContent = state.lang === 'ar' ? 'EN' : 'AR';
    document.getElementById('editHint').textContent = t('editHint');
    document.getElementById('exportBtn').textContent = t('tbBackup');
    document.getElementById('importBtn').textContent = t('tbImport');
    document.getElementById('resetBtn').textContent = t('tbReset');
    document.getElementById('emptyTitle').textContent = t('emptyTitle');
    document.getElementById('emptyDesc').textContent = t('emptyDesc');
    document.getElementById('rootNameLabel').textContent = t('rootNameLabel');
    document.getElementById('rootName').placeholder = t('rootNamePh');
    document.getElementById('rootSpouseLabel').textContent = t('rootSpouseLabel');
    document.getElementById('rootSpouseName').placeholder = t('rootSpousePh');
    document.getElementById('createRootBtn').textContent = t('createBtn');
    document.getElementById('restoreBtnEmpty').textContent = t('restoreBackup');
    document.getElementById('joinCode').placeholder = t('joinCodePh');
    document.getElementById('nav_home').textContent = t('navHome');
    document.getElementById('nav_tree').textContent = t('navTree');
    document.getElementById('nav_kinship').textContent = t('navKinship');
    document.getElementById('nav_activity').textContent = t('navActivity');
    document.getElementById('nav_moments').textContent = t('navMoments');
    document.getElementById('nav_settings').textContent = t('navSettings');
  }

  /* ============== Tab router ============== */
  /* Immersive tree: a deliberate full-screen TOGGLE (works identically with a
     mouse or touch — no flicker, no timers). The button enters full screen
     (banner + bottom nav slide away); a floating exit button brings them back. */
  function setTreeImmersive(on){
    document.body.classList.toggle('tree-immersive', !!on);
    var b = document.getElementById('immersiveBtn');
    if(b){ b.textContent = on ? '⤡' : '⤢'; b.title = t(on ? 'immersiveOff' : 'immersiveOn'); }
    requestAnimationFrame(drawLinks); // re-fit the connector lines to the new height
  }
  function initImmersiveTree(){
    var b = document.getElementById('immersiveBtn');
    if(!b || b._immInit) return; b._immInit = true;
    b.onclick = function(){ setTreeImmersive(!document.body.classList.contains('tree-immersive')); };
  }

  var currentTabName = null;
  function showTab(name){
    var tabs = ['home', 'tree', 'moments', 'settings'];
    if(tabs.indexOf(name) < 0) name = 'tree';
    setTreeImmersive(false); // always restore chrome when switching tabs
    tabs.forEach(function(t){
      var p = document.getElementById('tab-' + t);
      if(p) p.classList.toggle('active', t === name);
    });
    document.querySelectorAll('.bottom-nav .nav-item').forEach(function(b){
      b.classList.toggle('active', b.getAttribute('data-tab') === name);
    });
    try{ localStorage.setItem('ft_tab', name); }catch(e){}
    if(name === 'home' && window.__ftRenderHome) window.__ftRenderHome();
    if(name === 'settings' && window.__ftRenderSettings) window.__ftRenderSettings();
    /* Moments used to be a slide-over only reachable via the CTA button, which
       is what subscribed to the live feed. Now it's also a regular tab (bottom
       nav + the home card), so the subscription has to follow the tab switch
       itself, not just that one button — otherwise the feed silently never
       loads when reached those other ways. Unsubscribe on the way out so a
       background listener doesn't linger. */
    if(name === 'moments' && window.__ftOpenMomentsTab) window.__ftOpenMomentsTab();
    if(currentTabName === 'moments' && name !== 'moments' && window.__ftCloseMomentsTab) window.__ftCloseMomentsTab();
    currentTabName = name;
    /* The tree's connector lines are positioned from getBoundingClientRect,
       which returns all-zero rects while #tab-tree is display:none. If the
       tree was (re)rendered while another tab was showing — e.g. cloud data
       arrives while the user is on Home — the lines never got real
       coordinates. Redraw them now that the tab is actually visible. */
    if(name === 'tree' && typeof drawLinks === 'function') requestAnimationFrame(function(){ drawLinks(); centerStage(); });
  }
  window.__ftShowTab = showTab;
  document.getElementById('linkedViewBack').onclick = function(){ window.__ftExitLinkedView(); };
  document.querySelectorAll('.bottom-nav .nav-item').forEach(function(b){
    b.addEventListener('click', function(){
      // Two nav slots are ACTIONS (open a sheet / start a mode), not view tabs.
      var action = b.getAttribute('data-action');
      if(action === 'kinship'){ startKinship(); return; }
      if(action === 'activity'){ if(window.__ftCloud && window.__ftCloud.showActivityLog) window.__ftCloud.showActivityLog(); else toast(t('comingSoon')); return; }
      showTab(b.getAttribute('data-tab'));
    });
  });
  initImmersiveTree();

  function switchLang(newLang){
    if(newLang !== 'ar' && newLang !== 'en') return;
    if(state.lang === newLang) return;
    state.lang = newLang;
    scheduleSave();
    applyLang();
    closeSheet();
    render();
  }
  document.getElementById('langBtn').addEventListener('click', function(){
    switchLang(state.lang === 'ar' ? 'en' : 'ar');
  });

  /* ============== Helpers ============== */
  function getPerson(id){ return state.people[id]; }

  /* ---- Name helpers (bilingual + live nasab) ---- */
  function ownName(p, lang){
    if(!p) return '';
    var n = p.name;
    if(typeof n === 'string') return n;                 // legacy, pre-migration
    if(!n) return '';
    return n[lang] || n[lang === 'ar' ? 'en' : 'ar'] || '';
  }
  function firstNameOf(p){ return ownName(p, state.lang); }
  // A readable string from a raw name value ({ar,en} or legacy string) — for logs.
  function nameStr(nm){ return typeof nm === 'string' ? nm : (nm && (nm[state.lang] || nm.ar || nm.en)) || ''; }
  function fatherOfPerson(p){
    if(!p || !p.parentId) return null;
    var par = getPerson(p.parentId); if(!par) return null;
    if(par.gender === 'm') return par;                  // parent is the father
    var spId = par.spouseIds && par.spouseIds[0];       // parent is mother -> father = her husband
    var sp = spId ? getPerson(spId) : null;
    return (sp && sp.gender === 'm') ? sp : null;
  }
  function motherOfPerson(p){
    if(!p || !p.parentId) return null;
    var par = getPerson(p.parentId); if(!par) return null;
    if(par.gender === 'f') return par;                  // parent is the mother
    var spId = par.spouseIds && par.spouseIds[0];       // parent is father -> mother = his wife
    var sp = spId ? getPerson(spId) : null;
    return (sp && sp.gender === 'f') ? sp : null;
  }
  /* The stored name IS the full nasab (as the user typed it), in the current
     language. We do NOT recompute it by walking the tree — hand-typed Arabic
     nasab doesn't strip/re-append cleanly (mixed alef forms, merged words), and
     doing so duplicated the ancestor chain. Store and show the name as-is. */
  function fullNameOf(p){ return ownName(p, state.lang); }
  function famNameOf(){
    var f = state.familyName;
    if(typeof f === 'string') return f;
    if(!f) return '';
    return f[state.lang] || f[state.lang === 'ar' ? 'en' : 'ar'] || '';
  }

  function genOfPerson(id){ var p = getPerson(id), depth = 0; while(p && p.parentId){ depth++; p = getPerson(p.parentId); } return depth; }
  var genColors = ["var(--emerald)","var(--teal)","var(--gold)","var(--plum)"];

  function calcAge(birthDateStr){
    if(!birthDateStr) return null;
    var b = parseDate(birthDateStr);   // local parse — avoids UTC day/age drift
    if(!b) return null;
    var today = new Date();
    var age = today.getFullYear() - b.getFullYear();
    var m = today.getMonth() - b.getMonth();
    if(m < 0 || (m === 0 && today.getDate() < b.getDate())) age--;
    return age >= 0 ? age : null;
  }

  /* Date helpers: show every date in Gregorian AND Hijri (Umm al-Qura) using the
     browser's Intl — no libraries. If a runtime lacks the Islamic calendar,
     hijriText returns '' (try/catch) and only the Gregorian date shows. */
  // Parse a stored 'YYYY-MM-DD' as LOCAL midnight (not UTC): `new Date('1956-05-21')`
  // is UTC midnight, which then formats as the PREVIOUS day in negative-offset
  // zones — so "21 May" showed as "20 May". Building from components fixes that.
  function parseDate(str){
    if(!str) return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(str));
    var d = m ? new Date(+m[1], +m[2]-1, +m[3]) : new Date(str);
    return isNaN(d.getTime()) ? null : d;
  }
  function gregText(str){
    var d = parseDate(str); if(!d) return '';
    try { return new Intl.DateTimeFormat(state.lang === 'en' ? 'en-GB' : 'ar', { day:'numeric', month:'long', year:'numeric' }).format(d); }
    catch(e){ return str; }
  }
  function hijriText(str){
    var d = parseDate(str); if(!d) return '';
    try {
      var loc = (state.lang === 'en' ? 'en-US' : 'ar-SA') + '-u-ca-islamic-umalqura';
      return new Intl.DateTimeFormat(loc, { day:'numeric', month:'long', year:'numeric', era:'short' }).format(d);
    } catch(e){ return ''; }
  }
  function fmtDate(str){ var g = gregText(str), h = hijriText(str); return g ? (h ? (g + ' — ' + h) : g) : ''; }
  function ageYears(birthStr, refStr){
    var b = parseDate(birthStr); if(!b) return null;
    var ref = refStr ? parseDate(refStr) : new Date(); if(!ref) return null;
    var a = ref.getFullYear() - b.getFullYear();
    var m = ref.getMonth() - b.getMonth();
    if(m < 0 || (m === 0 && ref.getDate() < b.getDate())) a--;
    return a < 0 ? null : a;
  }
  function lifespanText(birthStr, deathStr){
    var n = ageYears(birthStr, deathStr);
    if(n === null || !deathStr) return '';
    return state.lang === 'en' ? ('lived ' + n + ' years') : ('عاش ' + n + ' سنة');
  }

  function toast(msg){
    var el = document.getElementById('toast');
    el.textContent = msg; el.classList.add('show');
    clearTimeout(el._timer);
    el._timer = setTimeout(function(){ el.classList.remove('show'); }, 2200);
  }

  function escapeHtml(s){
    return String(s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; });
  }

  /* ============== Photo handling ============== */
  window.ftPhotoSource = ftPhotoSource;
  window.ftPhotosNeedingMigration = ftPhotosNeedingMigration;

  // Gradual, loss-safe migration of embedded base64 photos to Storage. Converts a
  // small batch: fetch the data URL -> Blob, upload, set photoPath, and only THEN
  // clear the base64 (so a failed upload never loses the original). Stops on the
  // first failure and resumes next session. Returns remaining count so the caller
  // can pace batches.
  window.__ftMigratePhotoBatch = async function(treeId, limit){
    // Defense in depth: never migrate while viewing another tree — `state` is the
    // remote tree but treeId is the user's own, so this would upload a stranger's
    // photos into the user's own Storage (cross-tree write).
    if(linkedView) return { migrated:false, remaining:0 };
    if(!treeId || !window.__ftPhotos || !window.ftPhotoPaths) return { migrated:false, remaining:0 };
    var ids = ftPhotosNeedingMigration(state.people).slice(0, limit || 5);
    var changed = false;
    for(var i=0;i<ids.length;i++){
      var id = ids[i], p = state.people[id];
      if(!p) continue;
      try{
        // p.photo is already a base64 data URL — store it as its own photo doc.
        var path = window.ftPhotoPaths.person(treeId, id);
        await window.__ftPhotos.uploadPhoto(path, p.photo);
        p.photoPath = path; p.photo = null; changed = true;   // clear base64 ONLY after upload OK
      }catch(e){ try{ console.error('[photo-migrate] failed for', id, e && e.code); }catch(_){}; break; }
    }
    if(changed) scheduleSave();
    return { migrated: changed, remaining: ftPhotosNeedingMigration(state.people).length };
  };

  function resizeImage(file, maxSize, cb){
    var reader = new FileReader();
    reader.onload = function(e){
      var img = new Image();
      img.onload = function(){
        var w = img.width, h = img.height;
        var scale = Math.min(1, maxSize / Math.max(w, h));
        var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
        var canvas = document.createElement('canvas');
        canvas.width = cw; canvas.height = ch;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, cw, ch);
        var dataUrl = canvas.toDataURL('image/jpeg', 0.72);   // instant preview
        canvas.toBlob(function(blob){ cb(blob, dataUrl); }, 'image/jpeg', 0.72);
      };
      img.onerror = function(){ cb(null, null); };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  /* Notifies the cloud module (if active) so it can record who did what. */
  function logActivity(action, personName, detail){
    if(window.__ftCloud && window.__ftCloud.logActivity) window.__ftCloud.logActivity(action, personName, detail);
  }

  /* ============== Mutations ============== */
  function createRoot(name, spouseName){
    var root = newPerson(name, 'm', null);
    state.people[root.id] = root;
    state.rootId = root.id;
    if(spouseName && spouseName.trim()){
      var sp = newPerson(spouseName.trim(), 'f', null);
      state.people[sp.id] = sp;
      root.spouseIds.push(sp.id);
      sp.spouseIds.push(root.id);
    }
    if(!famNameOf() || famNameOf() === t('appName')){
      var first = name.split(' ')[0];
      state.familyName = { ar: t('familyPrefix')+first+t('familySuffix'), en: (window.ftTranslit?window.ftTranslit(first):first)+' Family' };
    }
    scheduleSave(); render();
    logActivity('add', nameStr(name));
  }

  /* A blood-line member is the root or anyone with a parent in the tree; an
     in-law spouse has no parent and isn't the root. */
  function isBloodMember(pid){
    var p = getPerson(pid);
    return !!p && (pid === state.rootId || p.parentId != null);
  }
  /* Given the card the user clicked +child on, resolve where the child must
     actually attach and whose name the nasab uses:
       - anchorId: the couple's blood-line member, so the child RENDERS (renderUnit
         only shows the primary member's childrenIds — a child hung off an in-law
         spouse would be invisible).
       - fatherId: the male of the couple, because a child is nasab'd to the FATHER,
         not to whichever parent's card was tapped. */
  function coupleContext(clickedId){
    var clicked = getPerson(clickedId);
    var spId = (clicked.spouseIds && clicked.spouseIds[0]) || null;
    var sp = spId ? getPerson(spId) : null;
    var anchorId = clickedId;
    if(sp && !isBloodMember(clickedId) && isBloodMember(spId)) anchorId = spId; // tapped the in-law
    var fatherId = clicked.gender === 'm' ? clickedId : (sp && sp.gender === 'm' ? spId : null);
    return { anchorId: anchorId, fatherId: fatherId };
  }

  function addChild(parentId, name, gender){
    var child = newPerson(name, gender, parentId);
    state.people[child.id] = child;
    getPerson(parentId).childrenIds.push(child.id);
    scheduleSave(); render();
    logActivity('add', nameStr(name));
  }

  function addSpouse(personId, name, gender){
    var sp = newPerson(name, gender, null);
    state.people[sp.id] = sp;
    getPerson(personId).spouseIds.push(sp.id);
    sp.spouseIds.push(personId);
    scheduleSave(); render();
    logActivity('add', nameStr(name));
  }

  function updatePerson(id, data){
    var p = getPerson(id);
    var changed = [];
    if(JSON.stringify(p.name) !== JSON.stringify(data.name)) changed.push('الاسم');
    if(p.gender !== data.gender) changed.push('النوع');
    if((p.birthDate || null) !== (data.birthDate || null)) changed.push('تاريخ الميلاد');
    if((p.deathDate || null) !== (data.deathDate || null)) changed.push('تاريخ الوفاة');
    if((p.residence || '') !== (data.residence || '')) changed.push('مكان الإقامة');
    if((p.bio || '') !== (data.bio || '')) changed.push('النبذة');
    if(!!p.deceased !== !!data.deceased) changed.push('الحالة');
    if((data.photo !== undefined || data.photoPath !== undefined) &&
       (p.photo !== data.photo || p.photoPath !== data.photoPath)) changed.push('الصورة');

    p.name = data.name; p.gender = data.gender;
    p.birthDate = data.birthDate || null;
    if(data.deathDate !== undefined) p.deathDate = data.deathDate || null;
    p.residence = data.residence || '';
    p.bio = data.bio || '';
    if(data.deceased !== undefined) p.deceased = !!data.deceased;
    if(data.photo !== undefined) p.photo = data.photo;
    if(data.photoPath !== undefined) p.photoPath = data.photoPath;
    scheduleSave(); render();
    if(changed.length){ logActivity('edit', nameStr(data.name), changed.join('، ')); }
  }

  function countDescendants(id){
    var p = getPerson(id), n = 0;
    (p.childrenIds || []).forEach(function(cid){ n += 1 + countDescendants(cid); });
    return n;
  }

  function deletePerson(id){
    var p = getPerson(id);
    if(!p) return;
    var deletedName = nameStr(p.name);
    (p.childrenIds || []).slice().forEach(deletePerson);
    (p.spouseIds || []).forEach(function(sid){
      var sp = getPerson(sid);
      if(sp) sp.spouseIds = sp.spouseIds.filter(function(x){ return x !== id; });
    });
    if(p.parentId){
      var parent = getPerson(p.parentId);
      if(parent) parent.childrenIds = parent.childrenIds.filter(function(x){ return x !== id; });
    }
    // Best-effort delete the person's Storage-doc photo too, else it lingers
    // readable by any member at its deterministic path (leak + privacy). Fires
    // per descendant because deletePerson recurses above.
    if(p.photoPath && window.__ftPhotos && window.__ftPhotos.deletePhoto){
      window.__ftPhotos.deletePhoto(p.photoPath).catch(function(e){ try{ console.warn('orphan photo delete failed', p.photoPath, e && e.code); }catch(_){} });
    }
    delete state.people[id];
    if(state.rootId === id){ state.rootId = null; state.familyName = ""; }
    scheduleSave(); render();
    logActivity('delete', deletedName);
  }

  /* ---- Hidden-records maintenance ----
     The tree renders by walking childrenIds from the root (spouses shown beside
     their partner). Records whose parent link desynced during an old import have
     no card, so they cannot be managed from the tree. This surfaces them in a
     list so the owner can Show (relink) the real ones and Delete the duplicates. */
  function computeVisibleMap(){
    var vis = {};
    function walk(id){
      var p = getPerson(id); if(!p || vis[id]) return;
      vis[id] = true;
      (p.spouseIds || []).forEach(function(s){ if(getPerson(s)) vis[s] = true; });
      (p.childrenIds || []).forEach(walk);
    }
    if(state.rootId) walk(state.rootId);
    return vis;
  }
  function hiddenIds(){
    var vis = computeVisibleMap();
    return Object.keys(state.people).filter(function(id){ return !vis[id]; });
  }
  // Make one hidden record appear in the tree by repairing its link to a VISIBLE
  // ancestor: link to its parent if the parent is visible; if the parent is a
  // hidden in-law, hang it on the parent's visible spouse; else restore the
  // parent first. Falls back to attaching under the root.
  function restorePerson(id, guard){
    var p = getPerson(id); if(!p) return;
    guard = guard || 0; if(guard > 64) return;
    var vis = computeVisibleMap();
    var parent = p.parentId ? getPerson(p.parentId) : null;
    if(parent){
      if(vis[p.parentId]){
        if(parent.childrenIds.indexOf(id) === -1) parent.childrenIds.push(id);
      } else {
        var bloodSpouse = (parent.spouseIds || []).filter(function(s){ return vis[s]; })[0];
        if(bloodSpouse){
          p.parentId = bloodSpouse;
          var bs = getPerson(bloodSpouse);
          if(bs.childrenIds.indexOf(id) === -1) bs.childrenIds.push(id);
        } else {
          restorePerson(p.parentId, guard + 1);
          if(parent.childrenIds.indexOf(id) === -1) parent.childrenIds.push(id);
        }
      }
    } else if(state.rootId && state.rootId !== id){
      p.parentId = state.rootId;
      var root = getPerson(state.rootId);
      if(root.childrenIds.indexOf(id) === -1) root.childrenIds.push(id);
    }
    scheduleSave(); render();
  }
  function directChildCount(id){
    return Object.keys(state.people).filter(function(k){ return state.people[k].parentId === id; }).length;
  }
  function showHiddenReview(){
    var hidden = hiddenIds();
    var body;
    if(!hidden.length){
      body = '<div class="context">' + t('hiddenNone') + '</div>';
    } else {
      body = hidden.map(function(id){
        var p = getPerson(id);
        var parent = p.parentId ? getPerson(p.parentId) : null;
        var kids = directChildCount(id);
        return '<div class="hidden-row">' +
          '<div class="hidden-info"><b>' + escapeHtml(nameStr(p.name)) + '</b>' +
          (parent ? '<span class="hidden-dim"> — ' + t('hiddenUnder') + ' ' + escapeHtml(nameStr(parent.name)) + '</span>' : '') +
          (kids ? '<span class="hidden-dim"> · ' + kids + ' ' + t('hiddenKids') + '</span>' : '') +
          '</div>' +
          '<div class="hidden-btns">' +
            '<button class="hidden-show" data-show="' + id + '">' + t('hiddenShow') + '</button>' +
            '<button class="hidden-del" data-del="' + id + '">' + t('hiddenDelete') + '</button>' +
          '</div></div>';
      }).join('');
    }
    openSheet('<h3>' + t('hiddenTitle') + ' (' + hidden.length + ')</h3>' +
      '<div class="context">' + t('hiddenDesc') + '</div>' +
      '<div class="hidden-list">' + body + '</div>');
    sheetBody.querySelectorAll('[data-show]').forEach(function(b){
      b.onclick = function(){ restorePerson(b.getAttribute('data-show')); showHiddenReview(); };
    });
    sheetBody.querySelectorAll('[data-del]').forEach(function(b){
      b.onclick = function(){
        var id = b.getAttribute('data-del');
        if(directChildCount(id) > 0 && !confirm(t('hiddenDelKids'))) return;
        deletePerson(id); showHiddenReview();
      };
    });
  }
  window.__ftShowHiddenReview = showHiddenReview;

  function toggleCollapse(id){
    getPerson(id).collapsed = !getPerson(id).collapsed;
    if(canEditCloud) scheduleSave(); // viewers can still collapse/expand locally for browsing; it just won't sync
    render();
  }

  function moveSibling(id, delta){
    var p = getPerson(id);
    if(!p || !p.parentId) return;
    var parent = getPerson(p.parentId);
    if(!parent) return;
    var idx = parent.childrenIds.indexOf(id);
    var newIdx = idx + delta;
    if(idx === -1 || newIdx < 0 || newIdx >= parent.childrenIds.length) return;
    var tmp = parent.childrenIds[idx];
    parent.childrenIds[idx] = parent.childrenIds[newIdx];
    parent.childrenIds[newIdx] = tmp;
    scheduleSave(); render();
  }

  /* ============== Rendering ============== */
  function totalMembers(){ return Object.keys(state.people).length; }
  function maxGeneration(){
    var max = 0;
    Object.keys(state.people).forEach(function(id){ max = Math.max(max, genOfPerson(id)); });
    return max + 1;
  }

  function renderStats(){
    var row = document.getElementById('statRow');
    if(!state.rootId){ row.innerHTML = ''; return; }
    var total = totalMembers(), gens = maxGeneration();
    var rootUnit = getPerson(state.rootId) ? 1 + getPerson(state.rootId).spouseIds.length : 0;
    row.innerHTML =
      '<div class="stat-pill"><b>'+total+'</b><span>'+t('statMembers')+'</span></div>'+
      '<div class="stat-pill"><b>'+gens+'</b><span>'+t('statGenerations')+'</span></div>'+
      '<div class="stat-pill"><b>'+rootUnit+'</b><span>'+t('statRoot')+'</span></div>';
  }

  // Deceased status: an explicit death date OR the dateless "deceased" flag
  // (lets the first/older generations be marked رحمه الله before dates are known).
  function isDeceased(p){ return !!(p && (p.deathDate || p.deceased)); }

  // Returns avatar inner HTML immediately (emoji or base64 <img>), and for a
  // Storage path inserts a placeholder <img data-photo-path> that fillPhotoRefs()
  // resolves to a real URL after the node is in the DOM.
  function avatarInnerHtml(rec, fallbackEmoji){
    var s = ftPhotoSource(rec);
    if(s.kind === 'base64') return '<img src="'+escapeHtml(s.value)+'" alt="">';
    // Carry the fallback emoji so a failed resolve reads as "no photo", not a
    // broken/blank image (see fillPhotoRefs). `fallbackEmoji` is an app emoji, safe.
    if(s.kind === 'path')   return '<img data-photo-path="'+escapeHtml(s.value)+'" data-fallback="'+escapeHtml(fallbackEmoji||'')+'" alt="">';
    return fallbackEmoji;
  }
  // Resolve any <img data-photo-path> under `root` to a real Storage URL. On
  // failure (offline transient, denied, or a genuinely missing file) swap the img
  // for its fallback emoji so it reads as "no photo" rather than a blank circle,
  // and log — a permanent object-not-found is a real data/consistency signal.
  function fillPhotoRefs(root){
    (root || document).querySelectorAll('img[data-photo-path]').forEach(function(img){
      var path = img.getAttribute('data-photo-path'); img.removeAttribute('data-photo-path');
      if(!(window.__ftPhotos && window.__ftPhotos.resolveURL)) return;  // no cloud: leave placeholder for next render
      window.__ftPhotos.resolveURL(path).then(function(u){
        img.src = u;   // u is a base64 data URL (same-origin, canvas-safe)
      }, function(err){
        try{ console.warn('photo resolve failed', path, err && err.code); }catch(e){}
        var fb = img.getAttribute('data-fallback');
        if(fb){ img.replaceWith(document.createTextNode(fb)); }   // person avatar -> emoji
        else { img.remove(); }                                    // moment photo -> drop the broken img
      });
    });
  }
  window.__ftFillPhotoRefs = fillPhotoRefs;

  function personCard(id){
    var p = getPerson(id);
    var depth = genOfPerson(id);
    var isRoot = id === state.rootId;
    var el = document.createElement('div');
    var deceased = isDeceased(p);
    el.className = 'card ' + (p.gender === 'f' ? 'female' : 'male') + (deceased ? ' deceased' : '');
    el.style.borderTopColor = genColors[depth % genColors.length];
    el.dataset.id = id;
    var childCount = p.childrenIds.length;
    var age = calcAge(p.birthDate);
    var lifespan = deceased ? lifespanText(p.birthDate, p.deathDate) : '';
    var avatarInner = avatarInnerHtml(p, (p.gender==='f' ? '👩' : '👨'));
    var siblingInfo = null;
    if(p.parentId){
      var parentP = getPerson(p.parentId);
      if(parentP){
        var sIdx = parentP.childrenIds.indexOf(id);
        siblingInfo = { idx: sIdx, count: parentP.childrenIds.length };
      }
    }
    el.innerHTML =
      (isRoot ? '<div class="root-badge">'+t('rootBadge')+'</div>' : '') +
      '<div class="avatar">'+avatarInner+'</div>' +
      '<div class="name">'+escapeHtml(fullNameOf(p))+'</div>' +
      (deceased ? '<div class="mem-tag">🕊 '+t('inMemory')+(lifespan ? ' · '+escapeHtml(lifespan) : '')+'</div>' : '') +
      '<div class="gen-badge">'+genLabel(depth)+'</div>' +
      (!deceased && age !== null ? '<div class="meta-line">🎂 '+ageText(age)+'</div>' : '') +
      (p.residence ? '<div class="meta-line">📍 '+escapeHtml(p.residence)+'</div>' : '') +
      (canEditCloud ? (
      '<div class="card-actions">' +
        '<button class="mini-btn" data-act="child" data-id="'+escapeHtml(id)+'" title="'+t('addChildTitle')+'">＋👶</button>' +
        (p.spouseIds.length < 4 ? '<button class="mini-btn" data-act="spouse" data-id="'+escapeHtml(id)+'" title="'+t('addSpouseTitle')+'">＋💍</button>' : '') +
        '<button class="mini-btn" data-act="edit" data-id="'+escapeHtml(id)+'" title="'+t('editTitle')+'">✎</button>' +
        (siblingInfo && siblingInfo.idx > 0 ? '<button class="mini-btn" data-act="moveleft" data-id="'+escapeHtml(id)+'" title="'+t('moveRightTitle')+'">▶</button>' : '') +
        (siblingInfo && siblingInfo.idx < siblingInfo.count - 1 ? '<button class="mini-btn" data-act="moveright" data-id="'+escapeHtml(id)+'" title="'+t('moveLeftTitle')+'">◀</button>' : '') +
        '<button class="mini-btn danger" data-act="delete" data-id="'+escapeHtml(id)+'" title="delete">🗑</button>' +
      '</div>') : '') +
      '';
    if(childCount > 0){
      var tog = document.createElement('div');
      tog.className = 'toggle-branch';
      tog.dataset.act = 'toggle'; tog.dataset.id = id;
      tog.textContent = p.collapsed ? '+' : '−';
      el.appendChild(tog);
    }
    return el;
  }

  function renderUnit(id){
    var p = getPerson(id);
    var unit = document.createElement('div');
    unit.className = 'unit';
    var couple = document.createElement('div');
    couple.className = 'couple';
    couple.dataset.coupleFor = id;
    couple.appendChild(personCard(id));
    p.spouseIds.forEach(function(sid){ if(getPerson(sid)) couple.appendChild(personCard(sid)); });
    unit.appendChild(couple);
    if(p.childrenIds.length > 0){
      var row = document.createElement('div');
      row.className = 'children-row' + (p.collapsed ? ' collapsed' : '');
      row.dataset.parentUnit = id;
      p.childrenIds.forEach(function(cid){ if(getPerson(cid)) row.appendChild(renderUnit(cid)); });
      unit.appendChild(row);
    }
    return unit;
  }

  // "My tree" (me-centred) view: when set, the tree renders starting at this
  // person instead of the family root, with an ancestor breadcrumb to climb back
  // up. It is a VIEW-only override — never persisted, never touches cloud data.
  var viewRootId = null;
  function centerTreeOn(id){
    if(!getPerson(id)) return;
    viewRootId = id;
    var cur = getPerson(id);
    if(cur && cur.collapsed) cur.collapsed = false; // ensure descendants show
    closeSheet();
    showTab('tree');
    render();
  }
  function clearMeView(){ viewRootId = null; render(); }
  function ancestorIds(id){
    var chain = [], cur = id, guard = 0;
    while(cur && getPerson(cur) && guard++ < 128){ chain.unshift(cur); cur = getPerson(cur).parentId; }
    return chain; // [realRoot, ..., id]
  }
  function renderMeViewBar(displayRoot){
    var bar = document.getElementById('meViewBar');
    if(!bar) return;
    if(!viewRootId || displayRoot === state.rootId){ bar.style.display = 'none'; bar.innerHTML = ''; return; }
    var chain = ancestorIds(displayRoot);
    var crumbs = chain.map(function(cid, i){
      var nm = escapeHtml(ownName(getPerson(cid), state.lang) || fullNameOf(getPerson(cid)));
      var isCurrent = (i === chain.length - 1);
      return '<button class="mv-crumb'+(isCurrent?' current':'')+'" data-mv="'+escapeHtml(cid)+'">'+nm+'</button>';
    }).join('<span class="mv-sep">›</span>');
    bar.innerHTML =
      '<button class="mv-full" data-mv-full="1">🌳 '+t('meViewFull')+'</button>' +
      '<button class="mv-export" data-mv-export="1">📷 '+t('meViewExport')+'</button>' +
      '<div class="mv-crumbs">'+crumbs+'</div>';
    bar.style.display = 'flex';
    bar.querySelector('[data-mv-full]').onclick = clearMeView;
    bar.querySelector('[data-mv-export]').onclick = function(){ exportTreeImage(); };
    bar.querySelectorAll('[data-mv]').forEach(function(b){
      b.onclick = function(){ centerTreeOn(b.getAttribute('data-mv')); };
    });
  }

  /* ============================================================
     Fan chart (الشجرة المروحية) — a descendant sunburst view, toggled from the
     tree tab. Geometry comes from the pure ftFan engine; this builds the SVG,
     controls, export and the kinship highlight, in the Family-Archive style.
     ============================================================ */
  var fanMode = false;
  var fanOpts = { generations: 4, mode: 'half' };   // the centre follows the me-view (viewRootId), like the normal tree
  var FAN_W = 1000, FAN_CX = 500, FAN_CY = 500, FAN_CENTER_R = 85, FAN_MAX_R = 470;

  // "First + father name" only (per the owner's rule) — the lineage is implied by
  // the ring position, so the full nasab would just crowd the wheel.
  function fanShortName(id){
    var p = getPerson(id); if(!p) return '';
    var full = (ownName(p, state.lang) || '').trim();
    var parts = full.split(/\s+/).filter(Boolean);
    return parts.slice(0, 2).join(' ') || full;
  }

  function syncFanView(){
    var stage = document.getElementById('stage'), fanStage = document.getElementById('fanStage'), toolbar = document.getElementById('toolbar');
    var tBtn = document.getElementById('viewTree'), fBtn = document.getElementById('viewFan');
    if(tBtn) tBtn.classList.toggle('active', !fanMode);
    if(fBtn) fBtn.classList.toggle('active', fanMode);
    if(stage) stage.style.display = fanMode ? 'none' : 'block';
    if(fanStage) fanStage.style.display = fanMode ? 'block' : 'none';
    if(toolbar) toolbar.style.display = fanMode ? 'none' : 'flex';   // zoom/export toolbar is tree-only
    if(fanMode) renderFan();
  }
  function setTreeView(mode){ fanMode = (mode === 'fan'); syncFanView(); }

  // The fan centre IS the me-view person ("شجرتي"), unified with the normal tree —
  // set via a person's profile ("شجرتي من هنا"), the picker, or a tap.
  function fanCenterId(){
    return (viewRootId && getPerson(viewRootId)) ? viewRootId : state.rootId;
  }

  function buildFanSvg(centerId){
    var full = fanOpts.mode === 'full';
    var cx = FAN_CX, cy = FAN_CY;
    var vbH = full ? 1000 : 560;
    var rt = (FAN_MAX_R - FAN_CENTER_R) / Math.max(1, fanOpts.generations);
    var lay = window.ftFan.layout(state.people, centerId, { generations: fanOpts.generations, mode: fanOpts.mode });
    var esc = escapeHtml;
    var lit = litPath, endA = litEnds ? litEnds[0] : null, endB = litEnds ? litEnds[1] : null;
    var segs = '', labels = '';
    lay.nodes.forEach(function(n){
      var rInner = FAN_CENTER_R + (n.depth - 1) * rt, rOuter = FAN_CENTER_R + n.depth * rt, rMid = (rInner + rOuter) / 2;
      var sh = window.ftFan.shadeFor(n.branchIndex, n.depth);
      var d = window.ftFan.arcPath(cx, cy, rInner, rOuter, n.startAngle, n.endAngle);
      var onLit = lit && lit.has(n.id), isEnd = (n.id === endA || n.id === endB);
      var dim = lit && !onLit;
      // Lit styling comes from CSS classes so it can GLOW + FLASH: endpoints change
      // colour (A emerald, B gold) and pulse; the path between them is a bright glow.
      var cls = onLit ? (n.id === endA ? 'fan-lit-a' : n.id === endB ? 'fan-lit-b' : 'fan-lit') : '';
      // While picking two people for kinship, mark the first-picked person (feedback,
      // since the fan has no cards to carry the tree's kin-a highlight).
      var picked = !cls && kinshipMode && (n.id === kinshipA);
      if(picked){ cls = 'fan-pick-a'; }
      if(picked) isEnd = true;   // white label on the recoloured segment
      var strokeAttr = (onLit || picked) ? '' : ' stroke="#FFFFFF" stroke-width="1.5"';
      segs += '<path d="'+d+'" fill="'+sh.fill+'"'+(cls?' class="'+cls+'"':'')+strokeAttr+(dim?' opacity="0.3"':'')+'></path>';
      // Label — RADIAL (along the radius, inner→outer) so even narrow wedges read:
      // a thin wedge has little arc width but the full ring thickness lengthwise.
      var span = Math.abs(n.endAngle - n.startAngle);
      if(rt < 24 || span * rMid < 11) return;   // skip only when truly too cramped
      var mid = (n.startAngle + n.endAngle) / 2;
      var tx = cx + rMid * Math.cos(mid), ty = cy + rMid * Math.sin(mid);
      var deg = mid * 180 / Math.PI; var norm = ((deg % 360) + 360) % 360; if(norm > 90 && norm < 270) deg += 180;   // keep upright
      var fs = n.depth <= 1 ? 15 : (n.depth === 2 ? 13 : 12);
      var tFill = isEnd ? '#FFFFFF' : sh.text;   // endpoints recolour to emerald/gold → white text reads on both
      labels += '<g transform="rotate('+deg.toFixed(2)+' '+tx.toFixed(1)+' '+ty.toFixed(1)+')"><text x="'+tx.toFixed(1)+'" y="'+ty.toFixed(1)+'" text-anchor="middle" dominant-baseline="central" fill="'+tFill+'" font-size="'+fs+'" font-weight="700" font-family="Amiri, Cairo, serif" style="pointer-events:none">'+esc(fanShortName(n.id))+'</text></g>';
    });
    // ring guides
    var guides = '';
    for(var g = 1; g <= fanOpts.generations; g++){
      var rr = FAN_CENTER_R + g * rt;
      if(full) guides += '<circle cx="'+cx+'" cy="'+cy+'" r="'+rr+'" fill="none" stroke="#E2E8F0" stroke-width="1"></circle>';
      else guides += '<path d="'+window.ftFan.arcPath(cx, cy, rr-0.01, rr, Math.PI, 2*Math.PI).split('Z')[0]+'" fill="none" stroke="#E2E8F0" stroke-width="1"></path>';
    }
    // centre disc + name(s)
    var cP = getPerson(centerId);
    var spouse = cP && cP.spouseIds && cP.spouseIds.length ? getPerson(cP.spouseIds[0]) : null;
    var centerLit = lit && lit.has(centerId);
    var cName = fanShortName(centerId);
    var cText = '<text x="'+cx+'" y="'+(cy + (full ? (spouse? -6 : 4) : -40))+'" text-anchor="middle" dominant-baseline="central" fill="#F6EFDD" font-size="18" font-weight="800" font-family="Amiri, Cairo, serif">'+esc(cName)+'</text>';
    if(spouse) cText += '<text x="'+cx+'" y="'+(cy + (full ? 20 : -16))+'" text-anchor="middle" dominant-baseline="central" fill="#EAD9AE" font-size="13" font-weight="600" font-family="Cairo, sans-serif">'+esc(fanShortName(spouse.id))+'</text>';
    var cCls = centerLit ? (centerId === endA ? 'fan-lit-a' : centerId === endB ? 'fan-lit-b' : 'fan-lit') : (kinshipMode && centerId === kinshipA ? 'fan-pick-a' : '');
    var centerCircle = '<circle id="fanCenterCircle" cx="'+cx+'" cy="'+cy+'" r="'+FAN_CENTER_R+'" fill="var(--emerald)"'+(cCls?' class="'+cCls+'"':' stroke="#FFFFFF" stroke-width="3"')+' style="cursor:pointer"></circle>';

    return '<svg id="fanSvg" class="fan-svg" viewBox="0 0 '+FAN_W+' '+vbH+'" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;display:block;">'+
      guides + segs + centerCircle + cText + labels + '</svg>';
  }

  function renderFan(){
    var host = document.getElementById('fanStage'); if(!host) return;
    if(!state.rootId || !getPerson(state.rootId)){ host.innerHTML = ''; return; }
    var centerId = fanCenterId();
    function chip(active, act, val, label){ return '<button type="button" class="fan-chip'+(active?' active':'')+'" data-fan="'+act+'" data-val="'+val+'">'+label+'</button>'; }
    var modeChips = '<div class="fan-group">'+chip(fanOpts.mode==='half','mode','half',t('fanHalf'))+chip(fanOpts.mode==='full','mode','full',t('fanFull'))+'</div>';
    var genChips = '<div class="fan-group">'+[3,4,5].map(function(g){ return chip(fanOpts.generations===g,'gen',g, localeDigits(g)); }).join('')+'</div>';
    // reset shows only when the view is centred away from the family root (me-view active)
    var resetBtn = (viewRootId && getPerson(viewRootId)) ? '<button type="button" class="fan-chip" id="fanResetBtn">'+t('fanReset')+'</button>' : '';
    var centerBtn = '<button type="button" class="fan-chip" id="fanCenterBtn">🎯 '+t('fanCenter')+': <b>'+escapeHtml(fanShortName(centerId))+'</b></button>' + resetBtn;
    var exportBtns = '<button type="button" class="fan-chip" id="fanPng">🖼 '+t('fanPng')+'</button>'+
                     '<button type="button" class="fan-chip" id="fanPdf">🖨 '+t('fanPdf')+'</button>';
    host.innerHTML = '<div class="fan-controls">'+modeChips+genChips+centerBtn+exportBtns+'</div>'+
      '<div class="fan-svg-wrap" id="fanSvgWrap">'+buildFanSvg(centerId)+'</div>';
    wireFanControls();
  }

  function wireFanControls(){
    var host = document.getElementById('fanStage');
    host.querySelectorAll('[data-fan]').forEach(function(b){
      b.onclick = function(){
        var k = b.getAttribute('data-fan'), v = b.getAttribute('data-val');
        if(k === 'mode') fanOpts.mode = v;
        else if(k === 'gen') fanOpts.generations = parseInt(v, 10);
        renderFan();
      };
    });
    var cb = document.getElementById('fanCenterBtn');
    if(cb) cb.onclick = function(){ pickFanCenter(); };
    var rb = document.getElementById('fanResetBtn');
    if(rb) rb.onclick = function(){ clearMeView(); };   // back to the family root (same as the normal tree)
    var png = document.getElementById('fanPng'); if(png) png.onclick = function(){ exportFan('png'); };
    var pdf = document.getElementById('fanPdf'); if(pdf) pdf.onclick = function(){ exportFan('pdf'); };
    // Tapping a person: while the relationship finder is active it PICKS that person
    // (so kinship works on the fan too); otherwise it opens their profile — where
    // "شجرتي من هنا" re-centres both views, exactly like tapping a card on the normal tree.
    function onFanPick(id){ if(kinshipMode){ pickKinship(id); } else { openProfile(id); } }
    var svg = document.getElementById('fanSvg');
    if(svg){
      var lay = window.ftFan.layout(state.people, fanCenterId(), { generations: fanOpts.generations, mode: fanOpts.mode });
      // segs are the fill!=none paths, in layout order (guides come first with fill none).
      var segPaths = Array.prototype.filter.call(svg.querySelectorAll('path'), function(p){ return p.getAttribute('fill') && p.getAttribute('fill') !== 'none'; });
      lay.nodes.forEach(function(n, i){ if(segPaths[i]){ segPaths[i].style.cursor = 'pointer'; segPaths[i].onclick = function(){ onFanPick(n.id); }; } });
      // the centre person is pickable too
      var centerCircleEl = document.getElementById('fanCenterCircle');
      if(centerCircleEl) centerCircleEl.onclick = function(){ onFanPick(fanCenterId()); };
    }
  }

  function pickFanCenter(){
    var ppl = state.people, ids = Object.keys(ppl);
    openSheet('<h3>🎯 '+t('fanCenter')+'</h3>'+
      '<div class="field"><input type="text" id="fanSearch" placeholder="'+escapeHtml(t('searchPlaceholder'))+'"></div>'+
      '<div class="lk-results" id="fanResults"></div>');
    var input = document.getElementById('fanSearch'), results = document.getElementById('fanResults');
    function show(list){
      results.innerHTML = list.map(function(id){ return '<button class="lk-result" data-id="'+escapeHtml(id)+'">'+escapeHtml(fullNameOf(ppl[id]))+'</button>'; }).join('');
      results.querySelectorAll('.lk-result').forEach(function(b){ b.onclick = function(){ centerTreeOn(b.getAttribute('data-id')); }; });   // sets the me-view centre (closes sheet + renders)
    }
    show(ids.slice(0, 10));
    input.addEventListener('input', function(){
      var q = this.value.trim().toLowerCase();
      show((q ? ids.filter(function(id){ return fullNameOf(ppl[id]).toLowerCase().indexOf(q) !== -1; }) : ids).slice(0, 12));
    });
    input.focus();
  }

  async function exportFan(kind){
    var wrap = document.getElementById('fanSvgWrap'); if(!wrap) return;
    toast(t('imgExporting'));
    try{
      await loadScriptOnce('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
        'sha384-ZZ1pncU3bQe8y31yfZdMFdSpttDoPmOZg2wguVK9almUodir1PghgT0eY7Mrty8H');
      var scale = Math.min(2, (window.devicePixelRatio || 1) * 1.4);
      var canvas = await window.html2canvas(wrap, { backgroundColor: getComputedStyle(document.body).getPropertyValue('--paper') || '#F2E9D8', scale: scale, useCORS: true });
      var name = (famNameOf().trim() || 'العائلة') + ' - مروحة';
      canvas.toBlob(function(blob){
        var url = URL.createObjectURL(blob);
        if(kind === 'png'){
          var a = document.createElement('a'); a.href = url; a.download = name + '.png';
          document.body.appendChild(a); a.click(); setTimeout(function(){ URL.revokeObjectURL(url); a.remove(); }, 1000);
        } else {
          // Open the rendered image in a new tab; the viewer prints / saves it as PDF.
          window.open(url, '_blank'); setTimeout(function(){ URL.revokeObjectURL(url); }, 60000);
        }
      }, 'image/png');
    }catch(e){ console.error('fan export failed', e); alert(t('imgExportFail')); }
  }

  function render(){
    renderStats();
    var emptyWrap = document.getElementById('emptyWrap');
    var canvas = document.getElementById('canvas');
    var toolbar = document.getElementById('toolbar');
    var titleEl2 = document.getElementById('familyTitle');
    titleEl2.setAttribute('contenteditable', canEditCloud ? 'true' : 'false');
    document.getElementById('createRootBtn').style.display = canEditCloud ? '' : 'none';
    document.getElementById('restoreBtnEmpty').style.display = canEditCloud ? '' : 'none';
    document.getElementById('importBtn').style.display = canEditCloud ? '' : 'none';
    document.getElementById('resetBtn').style.display = canEditCloud ? '' : 'none';

    if(!state.rootId || !getPerson(state.rootId)){
      emptyWrap.style.display = 'flex'; canvas.style.display = 'none'; toolbar.style.display = 'none';
      var vtE = document.getElementById('viewToggle'); if(vtE) vtE.style.display = 'none';
      var fsE = document.getElementById('fanStage'); if(fsE) fsE.style.display = 'none';
      fanMode = false;
      var mvb = document.getElementById('meViewBar'); if(mvb){ mvb.style.display = 'none'; }
      var svgEmpty = document.getElementById('linksSvg');
      svgEmpty.innerHTML = '';
      svgEmpty.style.width = '0px'; svgEmpty.style.height = '0px';
      /* Otherwise the banner keeps showing whatever family name was there before
         the tree was cleared (e.g. after "start a new tree") — a brand-new,
         empty tree should read as empty, not as a leftover of the old one. */
      titleEl2.textContent = famNameOf() || t('appName');
      return;
    }
    emptyWrap.style.display = 'none'; canvas.style.display = 'block'; toolbar.style.display = 'flex';

    // Me-centred view renders from the chosen person; otherwise from the real
    // family root. viewRootId is validated here so a deleted person can't strand
    // the view on a missing node.
    if(viewRootId && !getPerson(viewRootId)) viewRootId = null;
    var displayRoot = viewRootId || state.rootId;

    var treeRoot = document.getElementById('treeRoot');
    treeRoot.innerHTML = '';
    treeRoot.appendChild(renderUnit(displayRoot));
    fillPhotoRefs(treeRoot);   // resolve any Storage photo paths to URLs
    if(litPath) applyLitClasses();   // re-glow the relationship path after a rebuild
    var vtR = document.getElementById('viewToggle');
    if(vtR){ vtR.style.display = 'flex';
      var tb = document.getElementById('viewTree'), fb = document.getElementById('viewFan');
      if(tb) tb.textContent = t('viewTreeBtn'); if(fb) fb.textContent = t('viewFanBtn'); }
    syncFanView();   // honour the current tree/fan mode
    renderMeViewBar(displayRoot);
    document.getElementById('familyTitle').textContent = famNameOf() || t('appName');
    /* Title centered above the root couple, inside the canvas — so it scales and
       stays above the grandparents as the tree is zoomed. */
    var treeTitle = document.getElementById('treeTitle');
    if(treeTitle){
      if(viewRootId){
        // In me-view the heading names the person the tree is centred on.
        var who = ownName(getPerson(viewRootId), state.lang) || fullNameOf(getPerson(viewRootId));
        treeTitle.textContent = state.lang === 'en' ? (who + '’s line') : ('فرع ' + who);
      } else {
        var famName = famNameOf().trim();
        // Always show the word "tree" so the screen reads clearly as a family TREE.
        treeTitle.textContent = famName ? (state.lang === 'en' ? (famName + ' Tree') : ('شجرة ' + famName)) : '';
      }
    }

    requestAnimationFrame(drawLinks);
  }

  /* Offset of `el` relative to the canvas content origin, accumulated up the
     offsetParent chain. offsetLeft/offsetTop are LAYOUT metrics — unaffected by
     the canvas's transform:scale (interactive zoom) or its print-time zoom — so
     the coordinates we compute are in the canvas's own untransformed space. The
     svg lives inside the canvas, so it is scaled by exactly the same factor as
     the cards, and the lines stay glued to them at any zoom and when printing. */
  function offsetInCanvas(el, canvas){
    var x = 0, y = 0;
    while(el && el !== canvas){ x += el.offsetLeft; y += el.offsetTop; el = el.offsetParent; }
    return { x: x, y: y };
  }
  function drawLinks(){
    var svg = document.getElementById('linksSvg');
    var canvas = document.getElementById('canvas');
    svg.innerHTML = '';
    document.body.classList.toggle('kin-lighting', !!litPath);   // dim the tree's own lines while a path is lit
    // Cover the canvas content box in its own (untransformed) layout pixels.
    svg.style.width = canvas.scrollWidth + 'px';
    svg.style.height = canvas.scrollHeight + 'px';

    // A connector (parentCouple → child) glows when the child is on the lit path
    // and that child's parent couple holds a path member (the bloodline parent OR
    // its spouse — the path may ascend through the mother, who is a spouse card).
    function coupleOnPath(pid){
      if(litPath.has(pid)) return true;
      var pp = getPerson(pid);
      return !!(pp && (pp.spouseIds || []).some(function(s){ return litPath.has(s); }));
    }
    document.querySelectorAll('.children-row').forEach(function(row){
      if(row.classList.contains('collapsed')) return;
      var parentId = row.dataset.parentUnit;
      var coupleEl = document.querySelector('.couple[data-couple-for="'+(window.CSS && CSS.escape ? CSS.escape(parentId) : parentId)+'"]');
      if(!coupleEl) return;
      var parentLit = litPath && coupleOnPath(parentId);
      var cp = offsetInCanvas(coupleEl, canvas);
      var startX = cp.x + coupleEl.offsetWidth/2;
      var startY = cp.y + coupleEl.offsetHeight;
      var childUnits = row.children;
      for(var i=0;i<childUnits.length;i++){
        var childCouple = childUnits[i].querySelector('.couple');
        if(!childCouple) continue;
        var ch = offsetInCanvas(childCouple, canvas);
        var endX = ch.x + childCouple.offsetWidth/2;
        var endY = ch.y;
        var midY = startY + (endY - startY) * 0.55;
        var path = document.createElementNS('http://www.w3.org/2000/svg','path');
        path.setAttribute('d', 'M '+startX+' '+startY+' C '+startX+' '+midY+', '+endX+' '+midY+', '+endX+' '+endY);
        var childId = childCouple.dataset.coupleFor;
        if(parentLit && litPath.has(childId)) path.setAttribute('class', 'lit');
        svg.appendChild(path);
      }
    });
  }
  window.addEventListener('resize', function(){ requestAnimationFrame(drawLinks); });

  /* Glue the connector lines to the cards. The lines are positioned from
     getBoundingClientRect, so any change to card geometry moves the cards out
     from under the curves — most visibly when the font-size setting resizes
     every card, but also when the Arabic web fonts (Amiri/Cairo) finish loading
     a frame late, or when the tree tab goes from hidden (0px) to visible. A
     ResizeObserver fires exactly when the layout has actually settled at its new
     size, so we redraw then instead of guessing with a single rAF. Debounced via
     rAF so a burst of callbacks collapses into one redraw. */
  (function observeTreeGeometry(){
    if(typeof ResizeObserver === 'undefined') return; // graceful: other redraw paths still run
    var treeRoot = document.getElementById('treeRoot');
    if(!treeRoot) return;
    var scheduled = false;
    var ro = new ResizeObserver(function(){
      if(scheduled) return;
      scheduled = true;
      requestAnimationFrame(function(){ scheduled = false; drawLinks(); });
    });
    ro.observe(treeRoot);
  })();

  /* When the tree is wider than the stage (any real family, on any viewport),
     the stage opens scrolled to its start edge — the visitor lands on a stray
     spouse card or blank canvas instead of the root couple. Center the stage's
     scroll on the canvas so the root is what you see first. Uses rendered
     rects (not scrollWidth math) so it's correct under RTL's scroll-direction
     quirks without needing a direction check. */
  function centerStage(){
    var stage = document.getElementById('stage');
    var canvas = document.getElementById('canvas');
    if(!stage || !canvas) return;
    var stageRect = stage.getBoundingClientRect();
    var canvasRect = canvas.getBoundingClientRect();
    if(!canvasRect.width || !stageRect.width) return;
    var delta = (canvasRect.left + canvasRect.right)/2 - (stageRect.left + stageRect.right)/2;
    stage.scrollLeft += delta;
  }

  /* ============== Home tab ============== */
  var arDigits = {'0':'٠','1':'١','2':'٢','3':'٣','4':'٤','5':'٥','6':'٦','7':'٧','8':'٨','9':'٩'};
  function localeDigits(n){
    var s = String(n);
    if(state.lang !== 'ar') return s;
    return s.replace(/[0-9]/g, function(d){ return arDigits[d]; });
  }

  function homeCompletionHint(ppl, ids){
    if(!ids.length) return t('completionHintEmpty');
    for(var i=0;i<ids.length;i++){
      var p = ppl[ids[i]];
      if(!p.photo && !p.photoPath) return tf('completionHintMissingPhoto', {name: escapeHtml(fullNameOf(p))});
      if(!p.birthDate) return tf('completionHintMissingBirth', {name: escapeHtml(fullNameOf(p))});
    }
    return t('completionHintDone');
  }

  function occasionRowHtml(o){
    var p = getPerson(o.id); if(!p) return '';
    var female = p.gender === 'f';
    var icon = o.type === 'memorial' ? '🕊' : '🎂';
    var when = o.daysUntil === 0
      ? (o.type === 'memorial' ? t(female ? 'occMemorialTodayF' : 'occMemorialToday')
                               : t(female ? 'occBirthdayTodayF' : 'occBirthdayToday'))
      : tf('occInDays', { n: localeDigits(o.daysUntil) });
    var extra = o.type === 'memorial'
      ? t('occMemorialTag') + ' · ' + tf('occYearsSince', { n: localeDigits(o.years) })
      : tf('occTurning', { n: localeDigits(o.years) });
    var btn = o.type === 'memorial'
      ? '<button class="occ-greet" data-greet="'+escapeHtml(o.id)+'" data-otype="memorial">'+t('occDuaBtn')+'</button>'
      : '<button class="occ-greet" data-greet="'+escapeHtml(o.id)+'" data-otype="birthday">'+t('occGreetBtn')+'</button>';
    return '<div class="occ-row">'+
        '<div class="occ-main" data-profile="'+escapeHtml(o.id)+'">'+
          '<span class="occ-ic">'+icon+'</span>'+
          '<div class="occ-text"><b>'+escapeHtml(fullNameOf(p))+'</b>'+
            '<span class="occ-when">'+when+' · '+escapeHtml(extra)+'</span>'+
            '<span class="occ-date">'+escapeHtml(fmtDate(o.dateStr))+'</span>'+
          '</div>'+
        '</div>'+ btn +
      '</div>';
  }

  function occasionsCardHtml(){
    // Compute "today" in the viewer's chosen occasions timezone (device by default)
    // so a relative abroad can align reminders to the family's home timezone.
    var tz = occTz();
    var today = window.ftTodayInZone ? window.ftTodayInZone(tz) : new Date();
    var occ = (window.ftOccasions ? window.ftOccasions(state.people || {}, today, 30) : []);
    // Top card is strictly "today" — same-day occasions only. Upcoming ones
    // move to their own section at the very bottom of the page (so they never
    // push the family sections below the fold). See upcomingOccasionsHtml().
    var todayItems = occ.filter(function(o){ return o.daysUntil === 0; });
    var hasSoon = occ.some(function(o){ return o.daysUntil > 0; });
    var body;
    if(todayItems.length){
      body = todayItems.map(occasionRowHtml).join('');
    } else if(hasSoon){
      body = '<div class="occ-empty">'+t('todayNoneToday')+'</div>';
    } else {
      body = '<div class="occ-empty">'+t('todayEmpty')+
             '<button class="occ-adddates" data-go="adddates">'+t('todayAddDates')+'</button></div>';
    }
    var head = t('todayTitle') + (tz ? ' <span class="occ-tz">('+escapeHtml(occTzLabel(tz))+')</span>' : '');
    return '<div class="occ-card"><div class="occ-head">'+head+'</div>'+body+'</div>';
  }

  // Upcoming occasions (daysUntil > 0) — rendered as the LAST block on Home so
  // the sections, search and completion meter all sit above this list.
  function upcomingOccasionsHtml(){
    var tz = occTz();
    var today = window.ftTodayInZone ? window.ftTodayInZone(tz) : new Date();
    var occ = (window.ftOccasions ? window.ftOccasions(state.people || {}, today, 30) : []);
    var soonItems = occ.filter(function(o){ return o.daysUntil > 0; });
    if(!soonItems.length) return '';
    return '<div class="occ-card occ-upcoming"><div class="occ-head">'+t('upcomingTitle')+'</div>'+
           soonItems.map(occasionRowHtml).join('')+'</div>';
  }

  function wireOccasionsCard(host){
    host.querySelectorAll('.occ-main[data-profile]').forEach(function(el){
      el.onclick = function(){ openProfile(el.getAttribute('data-profile')); };
    });
    host.querySelectorAll('.occ-greet[data-greet]').forEach(function(btn){
      btn.onclick = function(e){
        e.stopPropagation();
        var id = btn.getAttribute('data-greet');
        var p = getPerson(id); if(!p) return;
        var key = btn.getAttribute('data-otype') === 'memorial' ? 'greetMemorial' : 'greetBirthday';
        var msg = tf(key, { name: fullNameOf(p) });
        showTab('moments');
        setTimeout(function(){
          var ta = document.getElementById('momentText');
          if(ta){ ta.value = msg; ta.focus(); }
        }, 120);
      };
    });
    var addBtn = host.querySelector('.occ-adddates[data-go="adddates"]');
    if(addBtn) addBtn.onclick = function(){ showAddDates(); };
  }

  // Linked-families card (home surfacing): one row per linked family, tappable to
  // open that tree read-only. Owner-only (the grant holder) and only when links exist.
  function linkedFamiliesCardHtml(){
    if(linkedView) return '';   // not while already viewing another tree
    if(!(window.__ftCloud && window.__ftCloud.isOwner && window.__ftCloud.isOwner())) return '';
    if(!(window.ftLinks && window.__ftCloud.listLinks)) return '';
    var groups = window.ftLinks.groupLinksByTree(window.__ftCloud.listLinks());
    if(!groups.length) return '';
    var rows = groups.map(function(g){
      return '<div class="lf-row" data-lf-tree="'+escapeHtml(g.remoteTreeId)+'" data-lf-person="'+escapeHtml(g.firstRemotePersonId||'')+'">'+
        '<span class="lf-crest">🌳</span>'+
        '<div class="lf-main"><b>'+escapeHtml(famLabel(g.remoteFamilyName))+'</b>'+
          '<span class="lf-sub">'+tf('linkedFamiliesCount', { n: localeDigits(g.count) })+'</span></div>'+
        '<span class="lf-go">›</span></div>';
    }).join('');
    return '<div class="lf-card"><div class="lf-head">🔗 '+t('linkedFamiliesTitle')+'</div>'+rows+'</div>';
  }
  function wireLinkedFamiliesCard(host){
    host.querySelectorAll('.lf-row[data-lf-tree]').forEach(function(row){
      row.onclick = function(){
        var tid = row.getAttribute('data-lf-tree'), pid = row.getAttribute('data-lf-person');
        if(window.__ftCloud && window.__ftCloud.viewLinkedTree) window.__ftCloud.viewLinkedTree(tid, pid);
      };
    });
  }

  function renderHome(){
    var host = document.getElementById('tab-home');
    if(!host) return;
    var ppl = state.people || {};
    var ids = Object.keys(ppl);
    var count = ids.length;
    var gens = count ? maxGeneration() : 0;
    var photos = ids.filter(function(id){ return ppl[id].photo || ppl[id].photoPath; }).length;
    // Completeness now spans English names + dates + photos (via the shared
    // engine), so the meter reflects the bilingual requirement, not just photos.
    var comp = window.ftCompleteness ? window.ftCompleteness(ppl) : { percent: 0 };
    var pct = comp.percent;
    var fam = famNameOf().trim() ? famNameOf() : t('unnamedFamily');
    var hint = homeCompletionHint(ppl, ids);

    host.innerHTML =
      '<div class="masthead">' +
        '<div class="app-header-wrap"><img class="app-header-logo" src="app_header.png?v=18" alt="'+escapeHtml(t('appName'))+'"></div>' +
        '<div class="fam-row" id="familySwitcher"'+(window.__ftCloud&&window.__ftCloud.listMemberships?' role="button" tabindex="0"':'')+'><span class="crest"><img src="icon-192.png?v=18" alt="" class="crest-icon"></span><span class="family-name">'+escapeHtml(fam)+'</span>'+(window.__ftCloud&&window.__ftCloud.listMemberships?'<span class="fam-caret">⌄</span>':'')+'</div>' +
        '<div class="tadhib"><span class="dia">◆</span><span class="rule"></span><span class="dia">◆</span></div>' +
        '<div class="home-stat-row">' +
          '<div class="home-stat"><b>'+localeDigits(count)+'</b><span>'+t('statMembers')+'</span></div>' +
          '<div class="home-stat"><b>'+localeDigits(gens)+'</b><span>'+t('statGenerations')+'</span></div>' +
          '<div class="home-stat"><b>'+localeDigits(photos)+'</b><span>'+t('statPhotos')+'</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="home-body">' +
        occasionsCardHtml() +
        linkedFamiliesCardHtml() +
        '<div class="section-eyebrow"><span class="dia">◆</span><span>'+t('homeSectionsEyebrow')+'</span></div>' +
        '<div class="grid">' +
          '<div class="leaf tree" data-go="tree"><span class="corner">۞</span><div class="ic">🌳</div><h3>'+t('cardTree')+'</h3><p>'+t('cardTreeSub')+'</p></div>' +
          '<div class="leaf feed" data-go="moments"><span class="corner">۞</span><div class="ic">📰</div><h3>'+t('cardFeed')+'</h3><p>'+t('cardFeedSub')+'</p></div>' +
          '<div class="leaf activity" data-go="activity"><span class="corner">۞</span><div class="ic">📋</div><h3>'+t('cardActivity')+'</h3><p>'+t('cardActivitySub')+'</p></div>' +
          '<div class="leaf members" data-go="members"><span class="corner">۞</span><div class="ic">👥</div><h3>'+t('cardMembers')+'</h3><p>'+t('cardMembersSub')+'</p></div>' +
          '<div class="leaf stats" data-go="stats"><span class="corner">۞</span><div class="ic">📊</div><h3>'+t('cardStats')+'</h3><p>'+t('cardStatsSub')+'</p></div>' +
          '<div class="leaf places" data-go="places"><span class="corner">۞</span><div class="ic">📍</div><h3>'+t('cardPlaces')+'</h3><p>'+t('cardPlacesSub')+'</p></div>' +
        '</div>' +
        '<div class="home-search"><input type="text" id="homeSearch" placeholder="'+escapeHtml(t('searchPlaceholder'))+'"><button class="home-filter-btn" id="homeFilterBtn">'+t('filterBtn')+'</button><div class="home-search-results" id="homeSearchResults"></div></div>' +
        '<div class="meter-card tappable" id="meterCard" role="button" tabindex="0">' +
          '<div class="meter-top"><h3>'+t('completionTitle')+'</h3><b>'+localeDigits(pct)+'%</b></div>' +
          '<div class="bar"><i style="width:'+pct+'%"></i></div>' +
          '<div class="meter-hint"><span class="dot">◆</span><span>'+hint+'</span><span class="meter-cta">'+t('completionOpen')+' ›</span></div>' +
        '</div>' +
        upcomingOccasionsHtml() +
      '</div>';

    host.querySelector('[data-go="tree"]').onclick = function(){ showTab('tree'); };
    host.querySelector('[data-go="moments"]').onclick = function(){ showTab('moments'); };
    host.querySelector('[data-go="activity"]').onclick = function(){
      if(window.__ftCloud && window.__ftCloud.showActivityLog) window.__ftCloud.showActivityLog(); else toast(t('comingSoon'));
    };
    host.querySelector('[data-go="members"]').onclick = function(){
      if(window.__ftCloud && window.__ftCloud.showMembers) window.__ftCloud.showMembers(); else toast(t('comingSoon'));
    };
    host.querySelector('[data-go="stats"]').onclick = function(){ showStats(); };
    host.querySelector('[data-go="places"]').onclick = function(){ showPlaces(); };
    var filterBtn = host.querySelector('#homeFilterBtn'); if(filterBtn) filterBtn.onclick = function(){ showFilter(); };
    var meterCard = host.querySelector('#meterCard');
    if(meterCard){
      meterCard.onclick = function(){ showCompleteness(); };
      meterCard.onkeydown = function(e){ if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); showCompleteness(); } };
    }
    var fsw = document.getElementById('familySwitcher');
    if(fsw && window.__ftCloud && window.__ftCloud.listMemberships){
      fsw.onclick = showMyFamilies;
      fsw.onkeydown = function(e){ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); showMyFamilies(); } };
    }
    wireOccasionsCard(host);
    wireLinkedFamiliesCard(host);

    // Live people search: type a name → matching people → tap to jump to the card.
    var searchInput = document.getElementById('homeSearch');
    var resultsEl = document.getElementById('homeSearchResults');
    searchInput.addEventListener('input', function(){
      var q = this.value.trim().toLowerCase();
      resultsEl.innerHTML = '';
      if(!q) return;
      var matches = ids.filter(function(id){ return fullNameOf(ppl[id]).toLowerCase().indexOf(q) !== -1; });
      // Rank: the earlier the match sits in the name, the higher — so a person
      // whose FIRST name is the query (position 0) beats one who only carries it
      // in the nasab. Ties break alphabetically (Arabic-aware).
      matches.sort(function(a, b){
        var na = fullNameOf(ppl[a]).toLowerCase(), nb = fullNameOf(ppl[b]).toLowerCase();
        var ia = na.indexOf(q), ib = nb.indexOf(q);
        if(ia !== ib) return ia - ib;
        return na.localeCompare(nb, 'ar');
      });
      matches = matches.slice(0, 8);
      if(!matches.length){ resultsEl.innerHTML = '<div class="hs-empty">'+t('searchNoResults')+'</div>'; return; }
      resultsEl.innerHTML = matches.map(function(id){
        return '<div class="hs-result" data-id="'+escapeHtml(id)+'"><span class="hs-av">'+(ppl[id].gender==='f'?'👩':'👨')+'</span>'+escapeHtml(fullNameOf(ppl[id]))+'</div>';
      }).join('');
      resultsEl.querySelectorAll('.hs-result').forEach(function(r){ r.onclick = function(){ focusPerson(r.getAttribute('data-id')); }; });
    });
  }
  /* Jump to a person's card on the tree and flash it. */
  function focusPerson(id){
    var p = getPerson(id);
    if(!p){ toast(t('personNotShown')); return; }
    // Expand any collapsed ancestor so the target actually becomes visible
    // (collapsed branches render hidden, so scrolling to them does nothing).
    var changed = false, cur = getPerson(p.parentId), guard = 0;
    while(cur && guard++ < 128){ if(cur.collapsed){ cur.collapsed = false; changed = true; } cur = getPerson(cur.parentId); }
    if(changed){ scheduleSave(); render(); }
    showTab('tree');
    setTimeout(function(){
      var sel = '.card[data-id="'+(window.CSS && CSS.escape ? CSS.escape(id) : id)+'"]';
      var card = document.querySelector(sel);
      if(!card){ toast(t('personNotShown')); return; }   // disconnected/orphan record
      card.scrollIntoView({ behavior:'smooth', block:'center', inline:'center' });
      card.classList.add('kin-a');
      setTimeout(function(){ card.classList.remove('kin-a'); }, 1800);
    }, 120);
  }
  window.__ftRenderHome = renderHome;

  function showAddDates(){
    var missing = Object.keys(state.people).filter(function(id){ return !state.people[id].birthDate; });
    var rows = missing.map(function(id){
      return '<div class="adddate-row">'+
        '<span class="adddate-name">'+escapeHtml(fullNameOf(getPerson(id)))+'</span>'+
        '<input type="date" class="adddate-input" data-id="'+escapeHtml(id)+'">'+
      '</div>';
    }).join('');
    openSheet('<h3>'+t('addDatesTitle')+'</h3>'+
      '<div class="context">'+t('addDatesDesc')+'</div>'+
      '<div class="adddate-list">'+(missing.length ? rows : '<div class="context">'+t('addDatesNone')+'</div>')+'</div>');
    sheetBody.querySelectorAll('.adddate-input').forEach(function(inp){
      inp.onchange = function(){
        var id = inp.getAttribute('data-id'); var v = inp.value;
        if(!v) return;
        var p = getPerson(id); if(!p) return;
        p.birthDate = v; scheduleSave();
        var row = inp.parentNode; if(row) row.classList.add('saved');
        if(window.__ftRenderHome) renderHome();
      };
    });
  }
  window.__ftShowAddDates = showAddDates;

  function statTile(label, value, sub){
    return '<div class="stat-tile"><div class="stat-val">'+value+'</div>'+
      '<div class="stat-label">'+label+'</div>'+
      (sub ? '<div class="stat-sub">'+sub+'</div>' : '')+'</div>';
  }

  // A calm, earthy categorical set (from the brand palette + two harmonising
  // tones). Columns cycle through it so a chart is multi-coloured, per the owner's
  // preference; every column still carries its label + value, so identity never
  // rests on colour alone.
  // Calm, earthy per-CHART colours. Each chart (group) gets ONE distinct colour
  // across all its columns — different charts differ, columns within a chart
  // match. Every column still carries its label + value, so identity is clear.
  var CHART_COLORS = ['var(--emerald)', 'var(--gold)', 'var(--teal)', 'var(--plum)', '#A85532', '#3B6EA5'];
  // Vertical column chart: value on top, column grows from a shared baseline,
  // label below. All columns use `color`. items: [{label, count}].
  function chartBars(items, color){
    color = color || 'var(--emerald)';
    var max = items.reduce(function(m, it){ return it.count > m ? it.count : m; }, 0) || 1;
    return '<div class="chart-cols">' + items.map(function(it){
      var h = Math.round((it.count / max) * 100);
      // Per-item colour wins (used by the gender chart to mirror the card colours:
      // male green, female brown); otherwise the whole chart shares `color`.
      var c = it.color || color;
      return '<div class="ccol">' +
               '<div class="ccol-plot">' +
                 '<span class="ccol-val">'+localeDigits(it.count)+'</span>' +
                 '<span class="ccol-bar" style="height:'+h+'%;background:'+c+'"></span>' +
               '</div>' +
               '<div class="ccol-label">'+escapeHtml(it.label)+'</div>' +
             '</div>';
    }).join('') + '</div>';
  }
  var AGE_LABELS = { '0-12':'ageB012', '13-19':'ageB1319', '20-39':'ageB2039', '40-59':'ageB4059', '60+':'ageB60' };
  function statsChartsHtml(){
    if(!window.ftStatsBreakdown) return '';
    var bd = window.ftStatsBreakdown(state.people || {}, new Date());
    var out = '';
    // One distinct colour per chart (group), assigned in order from the palette.
    // Gender mirrors the card colours: male green (--emerald), female brown (the
    // female avatar's tone), so the chart reads the same as the tree.
    var genderItems = [
      { label: '♂ '+t('statsMales'),   count: bd.gender.m, color: 'var(--emerald)' },
      { label: '♀ '+t('statsFemales'), count: bd.gender.f, color: '#8f6620' }
    ];
    out += '<div class="chart-block"><div class="chart-title">'+t('chartGender')+'</div>'+chartBars(genderItems)+'</div>';
    if(bd.generations.length){
      var genItems = bd.generations.map(function(g){ return { label: genLabel(g.gen), count: g.count }; });
      out += '<div class="chart-block"><div class="chart-title">'+t('chartGenerations')+'</div>'+chartBars(genItems, CHART_COLORS[1])+'</div>';
    }
    var ageItems = bd.ageBuckets.filter(function(a){ return a.count > 0; }).map(function(a){ return { label: t(AGE_LABELS[a.key]), count: a.count }; });
    if(ageItems.length){
      out += '<div class="chart-block"><div class="chart-title">'+t('chartAges')+'</div>'+chartBars(ageItems, CHART_COLORS[2])+'</div>';
    }
    if(bd.topCities.length){
      var cityItems = bd.topCities.map(function(c){ return { label: c.city, count: c.count }; });
      out += '<div class="chart-block"><div class="chart-title">'+t('chartCities')+'</div>'+chartBars(cityItems, CHART_COLORS[3])+'</div>';
    }
    return '<div class="charts-wrap">'+out+'</div>';
  }
  // ---- Multi-family: "my families" sheet (list / switch / create / join) ----
  function famLabel(fam){ var n = fam && (fam[state.lang] || fam.ar || fam.en); return (n && n.trim()) ? n : t('unnamedFamily'); }
  function showMyFamilies(){
    if(!(window.__ftCloud && window.__ftCloud.listMemberships)) return;
    var mems = window.__ftCloud.listMemberships();
    var active = window.__ftCloud.getActiveTreeId();
    var rows = mems.map(function(m){
      var isActive = m.treeId === active;
      return '<button class="fam-item'+(isActive?' active':'')+'" data-tree="'+escapeHtml(m.treeId)+'">' +
               '<span class="fam-item-name">'+escapeHtml(famLabel(m.familyName))+'</span>' +
               '<span class="fam-item-role">'+t('role_'+m.role)+'</span>' +
               (isActive?'<span class="fam-item-active">●</span>':'') +
             '</button>';
    }).join('');
    openSheet('<h3>'+t('myFamiliesTitle')+'</h3>' +
      '<div class="fam-list">'+rows+'</div>' +
      '<button class="primary-btn" id="fam_create" style="margin-top:12px;">＋ '+t('createFamilyBtn')+'</button>' +
      '<button class="primary-btn" id="fam_join" style="margin-top:10px; background:var(--teal);">🔗 '+t('joinFamilyBtn')+'</button>');
    var sheet = document.getElementById('sheet');
    sheet.querySelectorAll('.fam-item').forEach(function(b){
      b.onclick = function(){
        var tid = b.getAttribute('data-tree');
        closeSheet();
        if(tid !== active){ window.__ftCloud.switchFamily(tid); return; }
        // Tapping the family you are already on used to do nothing, which looked
        // broken when a transient hiccup left it empty. Re-pull it from the cloud
        // — but only report success if a reload actually happened.
        if(window.__ftCloud.reloadActiveTree && window.__ftCloud.reloadActiveTree()){
          if(window.__ftShowTab) window.__ftShowTab('tree');
          toast(t('reloadingTree'));
        }
      };
    });
    document.getElementById('fam_create').onclick = showCreateFamily;
    document.getElementById('fam_join').onclick = showJoinFamily;
  }
  function showCreateFamily(){
    openSheet('<h3>'+t('createFamilyBtn')+'</h3>' +
      '<div class="field"><label>'+t('familyNameArLabel')+'</label><input type="text" id="cfam_ar"></div>' +
      '<div class="field"><label>'+t('familyNameEnLabel')+'</label><input type="text" id="cfam_en"></div>' +
      '<button class="primary-btn" id="cfam_go">'+t('createFamilyBtn')+'</button>');
    document.getElementById('cfam_go').onclick = function(){
      var ar = document.getElementById('cfam_ar').value.trim(), en = document.getElementById('cfam_en').value.trim();
      if(!ar){ toast(t('toastNameRequired')); return; }
      closeSheet(); toast(t('creatingFamily'));
      window.__ftCloud.createFamily({ ar: ar, en: en || ar });
    };
  }
  function showJoinFamily(){
    openSheet('<h3>'+t('joinFamilyBtn')+'</h3>' +
      '<div class="field"><label>'+t('inviteLinkLabel')+'</label><input type="text" id="jfam_link" placeholder="'+escapeHtml(t('inviteLinkPlaceholder'))+'"></div>' +
      '<button class="primary-btn" id="jfam_go">'+t('joinFamilyBtn')+'</button>');
    document.getElementById('jfam_go').onclick = function(){
      var link = document.getElementById('jfam_link').value.trim();
      if(!link){ toast(t('errBadInvite')); return; }
      closeSheet(); toast(t('joiningFamily'));
      window.__ftCloud.joinFamily(link);
    };
  }

  function showStats(){
    if(!window.ftStats){ toast(t('comingSoon')); return; }
    var s = window.ftStats(state.people || {}, new Date(), state.rootId);
    var body;
    if(!s.total){
      body = '<div class="context">'+t('statsEmpty')+'</div>';
    } else {
      var nm = function(id){ var p = getPerson(id); return p ? escapeHtml(fullNameOf(p)) : '—'; };
      var d = localeDigits;
      var tiles = [
        statTile(t('statsTotal'), d(s.total)),
        statTile(t('statsGenerations'), d(s.generations)),
        statTile(t('statsMales'), d(s.males)),
        statTile(t('statsFemales'), d(s.females)),
        statTile(t('statsLiving'), d(s.living)),
        statTile(t('statsDeceased'), d(s.deceased))
      ];
      if(s.avgAge != null) tiles.push(statTile(t('statsAvgAge'), tf('statsYearsVal', { n: d(s.avgAge) })));
      if(s.oldest) tiles.push(statTile(t('statsOldest'), tf('statsYearsVal', { n: d(s.oldest.age) }), nm(s.oldest.id)));
      if(s.youngest) tiles.push(statTile(t('statsYoungest'), tf('statsYearsVal', { n: d(s.youngest.age) }), nm(s.youngest.id)));
      if(s.mostChildren) tiles.push(statTile(t('statsMostChildren'), tf('statsChildrenVal', { n: d(s.mostChildren.count) }), nm(s.mostChildren.id)));
      if(s.topCity) tiles.push(statTile(t('statsTopCity'), escapeHtml(s.topCity.city), d(s.topCity.count)));
      tiles.push(statTile(t('statsWithBirth'), d(s.withBirthDate)));
      tiles.push(statTile(t('statsWithPhoto'), d(s.withPhoto)));
      body = statsChartsHtml() + '<div class="stats-grid">'+tiles.join('')+'</div>';
      // Maintenance nudge: surface a duplicate-review entry with a live count.
      var dupN = window.ftDuplicates ? window.ftDuplicates(state.people || {}).length : 0;
      body += '<button class="dup-cta" id="statsTimelineBtn">' +
              '<span>📜 '+t('timelineCtaLabel')+'</span>' +
              '<b>›</b></button>';
      body += '<button class="dup-cta'+(dupN?' has':'')+'" id="statsDupBtn">' +
              '<span>🔍 '+t('dupCtaLabel')+'</span>' +
              '<b>'+(dupN ? localeDigits(dupN) : t('dupNoneShort'))+'</b></button>';
    }
    openSheet('<h3>'+t('statsTitle')+'</h3>'+body);
    var tlBtn = document.getElementById('statsTimelineBtn');
    if(tlBtn) tlBtn.onclick = function(){ showTimeline(); };
    var dupBtn = document.getElementById('statsDupBtn');
    if(dupBtn) dupBtn.onclick = function(){ showDuplicates(); };
  }
  window.__ftShowStats = showStats;

  // Completeness detail: turn each data gap into a tap-to-fix invitation. Lists,
  // per field, exactly who is missing it (in tree order), and jumps to their
  // card on tap so the owner can fill it in.
  function showCompleteness(){
    if(!window.ftCompleteness){ toast(t('comingSoon')); return; }
    var comp = window.ftCompleteness(state.people || {});
    var head =
      '<h3>'+t('completionTitle')+'</h3>' +
      '<div class="comp-head">' +
        '<div class="comp-pct">'+localeDigits(comp.percent)+'%</div>' +
        '<div class="bar comp-bar"><i style="width:'+comp.percent+'%"></i></div>' +
      '</div>';

    if(!comp.total){ openSheet(head + '<div class="context">'+t('statsEmpty')+'</div>'); return; }
    if(comp.percent === 100){ openSheet(head + '<div class="comp-done">🎉 '+t('completionAllDone')+'</div>'); return; }

    var order = treeOrderMap();
    var byOrder = function(a, b){ return (order[a] == null ? 1e9 : order[a]) - (order[b] == null ? 1e9 : order[b]); };
    var labelKey = { nameEn: 'completionFieldNameEn', birthDate: 'completionFieldBirthDate', photo: 'completionFieldPhoto' };

    var sections = comp.fieldOrder.map(function(key){
      var miss = (comp.fields[key].missing || []).slice().sort(byOrder);
      if(!miss.length) return '';
      var rows = miss.map(function(id){
        var p = getPerson(id); if(!p) return '';
        return '<button class="comp-row" data-id="'+escapeHtml(id)+'">' +
                 '<span class="comp-av">'+(p.gender==='f'?'👩':'👨')+'</span>' +
                 '<span class="comp-name">'+escapeHtml(fullNameOf(p))+'</span>' +
                 '<span class="comp-go">›</span>' +
               '</button>';
      }).join('');
      return '<div class="comp-section">' +
               '<div class="comp-section-head"><span>'+t(labelKey[key])+'</span><b>'+localeDigits(miss.length)+'</b></div>' +
               rows +
             '</div>';
    }).join('');

    openSheet(head + '<div class="comp-intro context">'+t('completionIntro')+'</div>' + sections);

    var sheet = document.getElementById('sheet');
    if(sheet) sheet.querySelectorAll('.comp-row').forEach(function(r){
      r.onclick = function(){ var id = r.getAttribute('data-id'); closeSheet(); focusPerson(id); };
    });
  }
  window.__ftShowCompleteness = showCompleteness;

  // Duplicate review: list clusters of people who share a full nasab key (same
  // person entered twice). Each row jumps to that person's card so the owner can
  // compare and delete the extra manually — we never auto-merge (personId is
  // eternal, and cross-tree links point at ids).
  function showDuplicates(){
    if(!window.ftDuplicates){ toast(t('comingSoon')); return; }
    var clusters = window.ftDuplicates(state.people || {});
    var head = '<h3>'+t('dupTitle')+'</h3>';
    if(!clusters.length){
      openSheet(head + '<div class="comp-done">✅ '+t('dupNone')+'</div>');
      return;
    }
    var body = '<div class="comp-intro context">'+t('dupIntro')+'</div>';
    body += clusters.map(function(c){
      var rows = c.ids.map(function(id){
        var p = getPerson(id); if(!p) return '';
        var gen = genLabel(genOfPerson(id));
        return '<button class="comp-row" data-id="'+escapeHtml(id)+'">' +
                 '<span class="comp-av">'+(p.gender==='f'?'👩':'👨')+'</span>' +
                 '<span class="comp-name">'+escapeHtml(fullNameOf(p))+'</span>' +
                 '<span class="dup-gen">'+escapeHtml(gen)+'</span>' +
                 '<span class="comp-go">›</span>' +
               '</button>';
      }).join('');
      return '<div class="comp-section">' +
               '<div class="comp-section-head"><span>«'+escapeHtml(c.name)+'»</span><b>'+localeDigits(c.ids.length)+'</b></div>' +
               rows +
             '</div>';
    }).join('');
    openSheet(head + body);
    var sheet = document.getElementById('sheet');
    if(sheet) sheet.querySelectorAll('.comp-row').forEach(function(r){
      r.onclick = function(){ var id = r.getAttribute('data-id'); closeSheet(); focusPerson(id); };
    });
  }
  window.__ftShowDuplicates = showDuplicates;

  // Family timeline: the family's story across the years — births and deaths in
  // one chronological stream, grouped by decade. Each row jumps to the person.
  function showTimeline(){
    if(!window.ftTimeline){ toast(t('comingSoon')); return; }
    var events = window.ftTimeline(state.people || {});
    var head = '<h3>'+t('timelineTitle')+'</h3>';
    if(!events.length){ openSheet(head + '<div class="context">'+t('timelineEmpty')+'</div>'); return; }
    var html = '', lastDecade = null;
    events.forEach(function(e){
      var p = getPerson(e.id); if(!p) return;
      var decade = Math.floor(e.year / 10) * 10;
      if(decade !== lastDecade){
        html += '<div class="tl-decade">'+localeDigits(decade)+'</div>';
        lastDecade = decade;
      }
      var female = p.gender === 'f';
      var verb = e.type === 'death' ? t(female ? 'tlDiedF' : 'tlDied') : t(female ? 'tlBornF' : 'tlBorn');
      var icon = e.type === 'death' ? '🕊' : '🎂';
      html += '<button class="tl-row tl-'+e.type+'" data-id="'+escapeHtml(e.id)+'">' +
                '<span class="tl-year">'+localeDigits(e.year)+'</span>' +
                '<span class="tl-dot">'+icon+'</span>' +
                '<span class="tl-text"><b>'+escapeHtml(fullNameOf(p))+'</b> · '+verb+'</span>' +
              '</button>';
    });
    openSheet(head + '<div class="tl-list">'+html+'</div>');
    var sheet = document.getElementById('sheet');
    if(sheet) sheet.querySelectorAll('.tl-row').forEach(function(r){
      r.onclick = function(){ var id = r.getAttribute('data-id'); closeSheet(); focusPerson(id); };
    });
  }
  window.__ftShowTimeline = showTimeline;

  // Rank each person in family/tree order (father, then mother, then their
  // children — same order the tree renders), so name lists read naturally.
  function treeOrderMap(){
    var order = {}, i = 0;
    function visit(id){
      if(!id || !getPerson(id) || (id in order)) return;
      order[id] = i++;
      (getPerson(id).spouseIds || []).forEach(function(s){ if(getPerson(s) && !(s in order)) order[s] = i++; });
      (getPerson(id).childrenIds || []).forEach(visit);
    }
    if(state.rootId) visit(state.rootId);
    Object.keys(state.people).forEach(function(id){ if(!(id in order)) order[id] = i++; }); // stragglers last
    return order;
  }
  function byTreeOrder(order){ return function(a, b){ return (order[a] == null ? 1e9 : order[a]) - (order[b] == null ? 1e9 : order[b]); }; }

  function showPlaces(){
    if(!window.ftPlaces){ toast(t('comingSoon')); return; }
    var order = treeOrderMap();
    var r = window.ftPlaces(state.people || {});
    var body;
    if(!r.groups.length){
      body = '<div class="occ-empty">'+t('placesEmpty')+
             '<button class="occ-adddates" data-go="addres">'+t('placesAdd')+'</button></div>';
    } else {
      body = r.groups.map(function(g){
        var members = g.ids.slice().sort(byTreeOrder(order)).map(function(id){
          var p = getPerson(id); if(!p) return '';
          return '<div class="place-member" data-profile="'+escapeHtml(id)+'">'+escapeHtml(fullNameOf(p))+'</div>';
        }).join('');
        return '<div class="place-group"><div class="place-city">📍 '+escapeHtml(g.city)+' <span class="place-count">('+localeDigits(g.ids.length)+')</span></div>'+members+'</div>';
      }).join('');
      if(r.withoutCount > 0){
        body += '<div class="place-without">'+t('placesWithout')+': '+localeDigits(r.withoutCount)+
                ' <button class="place-addbtn" data-go="addres">'+t('placesAdd')+'</button></div>';
      }
    }
    openSheet('<h3>'+t('placesTitle')+'</h3>'+body);
    sheetBody.querySelectorAll('.place-member[data-profile]').forEach(function(el){
      el.onclick = function(){ openProfile(el.getAttribute('data-profile')); };
    });
    sheetBody.querySelectorAll('[data-go="addres"]').forEach(function(b){
      b.onclick = function(){ showAddResidence(); };
    });
  }
  window.__ftShowPlaces = showPlaces;

  function showAddResidence(){
    var missing = Object.keys(state.people).filter(function(id){ return !(state.people[id].residence || '').trim(); });
    var rows = missing.map(function(id){
      return '<div class="adddate-row">'+
        '<span class="adddate-name">'+escapeHtml(fullNameOf(getPerson(id)))+'</span>'+
        '<input type="text" class="addres-input" data-id="'+escapeHtml(id)+'" placeholder="'+escapeHtml(t('residencePh'))+'">'+
      '</div>';
    }).join('');
    openSheet('<h3>'+t('addResTitle')+'</h3>'+
      '<div class="context">'+t('addResDesc')+'</div>'+
      '<div class="adddate-list">'+(missing.length ? rows : '<div class="context">'+t('addResNone')+'</div>')+'</div>');
    sheetBody.querySelectorAll('.addres-input').forEach(function(inp){
      inp.onchange = function(){
        var p = getPerson(inp.getAttribute('data-id')); if(!p) return;
        var v = inp.value.trim(); if(!v) return;
        p.residence = v; scheduleSave();
        var row = inp.parentNode; if(row) row.classList.add('saved');
      };
    });
  }
  window.__ftShowAddResidence = showAddResidence;

  function showFilter(){
    var people = state.people || {};
    var ids = Object.keys(people);
    var order = treeOrderMap();
    var gensSet = {}; ids.forEach(function(id){ gensSet[genOfPerson(id)] = true; });
    var genOpts = Object.keys(gensSet).map(Number).sort(function(a,b){ return a-b; });
    var citySet = {}; ids.forEach(function(id){ var c=(people[id].residence||'').trim(); if(c) citySet[c]=true; });
    var cityOpts = Object.keys(citySet).sort(function(a,b){ return a.localeCompare(b,'ar'); });

    openSheet(
      '<h3>'+t('filterTitle')+'</h3>'+
      '<div class="field"><input type="text" id="flt_q" placeholder="'+escapeHtml(t('searchPlaceholder'))+'"></div>'+
      '<div class="filter-row">'+
        '<select id="flt_gen"><option value="">'+t('filterAllGens')+'</option>'+genOpts.map(function(g){ return '<option value="'+g+'">'+escapeHtml(genLabel(g))+'</option>'; }).join('')+'</select>'+
        '<select id="flt_gender"><option value="">'+t('filterAllGenders')+'</option><option value="m">'+t('statsMales')+'</option><option value="f">'+t('statsFemales')+'</option></select>'+
      '</div>'+
      '<div class="filter-row">'+
        '<select id="flt_status"><option value="">'+t('filterAllStatus')+'</option><option value="living">'+t('statsLiving')+'</option><option value="deceased">'+t('statsDeceased')+'</option></select>'+
        '<select id="flt_city"><option value="">'+t('filterAllCities')+'</option>'+cityOpts.map(function(c){ return '<option value="'+escapeHtml(c)+'">'+escapeHtml(c)+'</option>'; }).join('')+'</select>'+
      '</div>'+
      '<div class="filter-count" id="flt_count"></div>'+
      '<div class="filter-results" id="flt_results"></div>'
    );

    function apply(){
      var q = document.getElementById('flt_q').value.trim().toLowerCase();
      var gen = document.getElementById('flt_gen').value;
      var gender = document.getElementById('flt_gender').value;
      var status = document.getElementById('flt_status').value;
      var city = document.getElementById('flt_city').value;
      var matches = ids.filter(function(id){
        var p = people[id];
        if(q && fullNameOf(p).toLowerCase().indexOf(q) === -1) return false;
        if(gen !== '' && genOfPerson(id) !== +gen) return false;
        if(gender && p.gender !== gender) return false;
        if(status === 'living' && isDeceased(p)) return false;
        if(status === 'deceased' && !isDeceased(p)) return false;
        if(city && (p.residence||'').trim() !== city) return false;
        return true;
      });
      matches.sort(byTreeOrder(order));
      document.getElementById('flt_count').textContent = tf('filterCount', { n: localeDigits(matches.length) });
      var res = document.getElementById('flt_results');
      if(!matches.length){ res.innerHTML = '<div class="context">'+t('filterNoResults')+'</div>'; return; }
      res.innerHTML = matches.slice(0,100).map(function(id){
        var p = people[id];
        return '<div class="flt-result" data-profile="'+escapeHtml(id)+'"><span class="hs-av">'+(p.gender==='f'?'👩':'👨')+'</span>'+escapeHtml(fullNameOf(p))+(isDeceased(p)?' <span class="flt-dead">🕊</span>':'')+'</div>';
      }).join('');
      res.querySelectorAll('.flt-result[data-profile]').forEach(function(el){ el.onclick = function(){ openProfile(el.getAttribute('data-profile')); }; });
    }
    ['flt_q','flt_gen','flt_gender','flt_status','flt_city'].forEach(function(idf){
      var el = document.getElementById(idf); if(!el) return;
      el.addEventListener('input', apply); el.addEventListener('change', apply);
    });
    apply();
  }
  window.__ftShowFilter = showFilter;

  // Bulk-mark deceased without dates (for the older generations). A person already
  // deceased by a death date is shown checked & disabled (change that in their profile).
  function showMarkDeceased(){
    var ids = Object.keys(state.people);
    var rows = ids.map(function(id){
      var p = getPerson(id);
      var byDate = !!p.deathDate;
      return '<div class="adddate-row">'+
        '<span class="adddate-name">'+escapeHtml(fullNameOf(p))+'</span>'+
        '<input type="checkbox" class="deceased-check" data-id="'+escapeHtml(id)+'"'+(isDeceased(p)?' checked':'')+(byDate?' disabled':'')+'>'+
      '</div>';
    }).join('');
    openSheet('<h3>'+t('markDeceasedTitle')+'</h3>'+
      '<div class="context">'+t('markDeceasedDesc')+'</div>'+
      '<div class="adddate-list">'+(ids.length ? rows : '<div class="context">'+t('markDeceasedNone')+'</div>')+'</div>');
    sheetBody.querySelectorAll('.deceased-check').forEach(function(cb){
      cb.onchange = function(){
        var p = getPerson(cb.getAttribute('data-id')); if(!p) return;
        p.deceased = cb.checked; scheduleSave(); render();
      };
    });
  }
  window.__ftShowMarkDeceased = showMarkDeceased;

  /* ============== Settings tab ============== */
  function ftReadFontScale(){ try { return localStorage.getItem('ft_fontscale') || 'md'; } catch(e){ return 'md'; } }
  function ftSetFontScale(v){ try { localStorage.setItem('ft_fontscale', v); } catch(e){} applyFontScale(v); }
  function applyFontScale(mode){
    var m = (mode === 'sm' || mode === 'lg') ? mode : 'md';
    var html = document.getElementById('htmlRoot');
    html.classList.remove('fontscale-sm', 'fontscale-lg');
    if(m !== 'md') html.classList.add('fontscale-' + m);
  }
  window.__ftApplyFontScale = applyFontScale;

  function segHtml(id, options, active){
    return '<span class="set-seg" id="'+id+'">' + options.map(function(o){
      return '<button type="button" data-val="'+o.val+'" class="'+(o.val===active?'active':'')+'">'+o.label+'</button>';
    }).join('') + '</span>';
  }

  // ---- PWA install helpers ----
  function ftIsStandalone(){
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
           window.navigator.standalone === true;
  }
  function ftIsIos(){
    return /iphone|ipad|ipod/i.test(window.navigator.userAgent) && !window.MSStream;
  }
  // Build the "App" settings section. Three states: already installed, a live
  // install prompt available, or (iOS/unsupported) manual instructions.
  function installSectionHtml(){
    var installed = ftIsStandalone();
    var rowInner = installed
      ? '<span>📱 '+t('setInstall')+'</span><span class="set-val">'+t('installDone')+'</span>'
      : '<span>📱 '+t('setInstall')+'</span><span class="set-val set-val-accent">'+t('installReady')+' ›</span>';
    return '<div class="section-eyebrow" style="margin-top:18px;"><span class="dia">◆</span><span>'+t('setApp')+'</span></div>' +
      '<div class="set-group">' +
        '<div class="set-row'+(installed ? '' : ' set-row-click')+'" id="setInstallRow">'+rowInner+'</div>' +
      '</div>';
  }
  function ftTriggerInstall(){
    var dp = window.__ftDeferredInstall;
    if(dp && dp.prompt){
      dp.prompt();
      dp.userChoice && dp.userChoice.then(function(){ window.__ftDeferredInstall = null; renderSettings(); });
      return;
    }
    // No native prompt (iOS Safari, or the prompt was already dismissed): show
    // instructions in a sheet so they stay on screen. Branch on platform so a
    // non-Safari user is never handed iOS-only "Share button" steps.
    var title = ftIsIos() ? t('installIosTitle') : t('installMenuTitle');
    var steps = ftIsIos() ? t('installIosSteps') : t('installMenuSteps');
    openSheet(
      '<h3>'+title+'</h3>' +
      '<p style="line-height:1.9; font-size:15px; color:var(--ink-soft);">'+steps+'</p>'
    );
  }

  // Occasions timezone: a personal viewing preference (localStorage, never the
  // shared tree doc) letting a diaspora member pin birthday/memorial reminders to
  // the family's home timezone instead of their device's. '' = device default.
  var OCC_ZONES = [
    { v: '',                 ar: 'توقيت جهازي',      en: 'Device timezone' },
    { v: 'Africa/Cairo',     ar: 'القاهرة',          en: 'Cairo' },
    { v: 'Asia/Riyadh',      ar: 'الرياض',           en: 'Riyadh' },
    { v: 'Asia/Dubai',       ar: 'الإمارات',         en: 'UAE' },
    { v: 'Asia/Amman',       ar: 'عمّان',            en: 'Amman' },
    { v: 'Asia/Baghdad',     ar: 'بغداد',            en: 'Baghdad' },
    { v: 'Africa/Khartoum',  ar: 'الخرطوم',          en: 'Khartoum' },
    { v: 'Europe/London',    ar: 'لندن',             en: 'London' },
    { v: 'Europe/Berlin',    ar: 'أوروبا الوسطى',    en: 'Central Europe' },
    { v: 'America/New_York',    ar: 'نيويورك',       en: 'New York' },
    { v: 'America/Toronto',     ar: 'تورونتو',       en: 'Toronto' },
    { v: 'America/Los_Angeles', ar: 'لوس أنجلوس',    en: 'Los Angeles' },
    { v: 'Australia/Sydney',    ar: 'سيدني',         en: 'Sydney' }
  ];
  function occTz(){ try{ return localStorage.getItem('ft_occ_tz') || ''; }catch(e){ return ''; } }
  function setOccTz(v){ try{ if(v) localStorage.setItem('ft_occ_tz', v); else localStorage.removeItem('ft_occ_tz'); }catch(e){} }
  function occTzLabel(v){
    for(var i=0;i<OCC_ZONES.length;i++){ if(OCC_ZONES[i].v === v) return OCC_ZONES[i][state.lang === 'en' ? 'en' : 'ar']; }
    return v;
  }
  function occTzSelectHtml(){
    var cur = occTz();
    return '<select class="set-select" id="setOccTzSel">' + OCC_ZONES.map(function(z){
      var lbl = z[state.lang === 'en' ? 'en' : 'ar'];
      return '<option value="'+escapeHtml(z.v)+'"'+(z.v === cur ? ' selected' : '')+'>'+escapeHtml(lbl)+'</option>';
    }).join('') + '</select>';
  }

  function renderSettings(){
    var host = document.getElementById('tab-settings');
    if(!host) return;
    var fam = famNameOf().trim() ? famNameOf() : t('unnamedFamily');
    var curTheme = ftReadTheme();
    var curFont = ftReadFontScale();
    var hasCloud = !!window.__ftCloud;

    host.innerHTML =
      '<div class="masthead">' +
        '<div class="brand-row">' +
          '<div class="crest">⚙︎</div>' +
          '<div><div class="app-name">'+t('appName')+'</div><div class="family-name">'+t('settingsTitle')+'</div></div>' +
        '</div>' +
      '</div>' +
      '<div class="home-body">' +
        '<div class="section-eyebrow"><span class="dia">◆</span><span>'+t('setAppearance')+'</span></div>' +
        '<div class="set-group">' +
          '<div class="set-row">' +
            '<span>'+t('setLang')+'</span>' +
            segHtml('setLangSeg', [{val:'ar', label:'عربي'}, {val:'en', label:'EN'}], state.lang) +
          '</div>' +
          '<div class="set-row">' +
            '<span>'+t('setDark')+'</span>' +
            segHtml('setThemeSeg', [
              {val:'light', label:t('setLight')},
              {val:'dark', label:t('setDarkOpt')},
              {val:'auto', label:t('setAuto')}
            ], curTheme) +
          '</div>' +
          '<div class="set-row">' +
            '<span>'+t('setFont')+'</span>' +
            segHtml('setFontSeg', [
              {val:'sm', label:t('fontSm')},
              {val:'md', label:t('fontMd')},
              {val:'lg', label:t('fontLg')}
            ], curFont) +
          '</div>' +
          '<div class="set-row">' +
            '<span>🌍 '+t('setOccTz')+'</span>' +
            occTzSelectHtml() +
          '</div>' +
        '</div>' +
        installSectionHtml() +
        '<div class="section-eyebrow" style="margin-top:18px;"><span class="dia">◆</span><span>'+t('setFamily')+'</span></div>' +
        '<div class="set-group">' +
          '<div class="set-row'+(canEditCloud ? ' set-row-click' : '')+'" id="setFamilyNameRow">' +
            '<span>🏷️ '+t('setFamilyName')+'</span>' +
            '<span class="set-val">'+escapeHtml(fam)+(canEditCloud ? ' ›' : '')+'</span>' +
          '</div>' +
          (canEditCloud && hasCloud ? (
          '<div class="set-row set-row-click" id="setInviteRow">' +
            '<span>✉️ '+t('setInvite')+'</span>' +
            '<span class="set-val set-val-accent">›</span>' +
          '</div>') : '') +
          (hasCloud ? (
          '<div class="set-row set-row-click" id="setMembersRow">' +
            '<span>👥 '+t('setMembers')+'</span>' +
            '<span class="set-val">›</span>' +
          '</div>') : '') +
          (hasCloud ? (
          '<div class="set-row set-row-click set-row-danger" id="setSignoutRow">' +
            '<span>⏻ '+t('setSignout')+'</span>' +
          '</div>') : '') +
        '</div>' +
      '</div>';

    host.querySelectorAll('#setLangSeg button').forEach(function(btn){
      btn.onclick = function(){ switchLang(btn.dataset.val); renderSettings(); };
    });
    host.querySelectorAll('#setThemeSeg button').forEach(function(btn){
      btn.onclick = function(){ applyTheme(btn.dataset.val); renderSettings(); };
    });
    host.querySelectorAll('#setFontSeg button').forEach(function(btn){
      btn.onclick = function(){ ftSetFontScale(btn.dataset.val); renderSettings(); };
    });
    var tzSel = document.getElementById('setOccTzSel');
    if(tzSel) tzSel.onchange = function(){ setOccTz(tzSel.value); if(window.__ftRenderHome) window.__ftRenderHome(); };
    var installRow = document.getElementById('setInstallRow');
    if(installRow && !ftIsStandalone()) installRow.onclick = ftTriggerInstall;
    if(canEditCloud){
      document.getElementById('setFamilyNameRow').onclick = function(){
        showTab('tree');
        setTimeout(function(){
          var el = document.getElementById('familyTitle');
          if(el){ el.focus(); document.execCommand && document.execCommand('selectAll', false, null); }
        }, 0);
      };
    }
    if(canEditCloud && hasCloud){
      var invRow = document.getElementById('setInviteRow');
      if(invRow) invRow.onclick = function(){ window.__ftCloud.createInvite('editor'); };
    }
    if(hasCloud){
      var memRow = document.getElementById('setMembersRow');
      if(memRow) memRow.onclick = function(){
        if(window.__ftCloud.showMembers) window.__ftCloud.showMembers();
      };
    }
    if(hasCloud){
      var soRow = document.getElementById('setSignoutRow');
      if(soRow) soRow.onclick = function(){
        if(window.__ftCloud.signOut) window.__ftCloud.signOut();
      };
    }
  }
  window.__ftRenderSettings = renderSettings;

  /* ============== Sheets ============== */
  var overlay = document.getElementById('overlay');
  var sheet = document.getElementById('sheet');
  var sheetBody = document.getElementById('sheetBody');

  function openSheet(html){ sheetBody.innerHTML = html; overlay.classList.add('open'); sheet.classList.add('open'); }
  function closeSheet(){ overlay.classList.remove('open'); sheet.classList.remove('open'); pendingPhoto = undefined; if(typeof clearKinHighlights==='function') clearKinHighlights(); }
  overlay.addEventListener('click', closeSheet);
  (function(){ var sc = document.getElementById('sheetClose'); if(sc) sc.addEventListener('click', closeSheet); })();

  function photoRowHtml(existingPhoto){
    return '<div class="field"><label>'+t('photoLabel')+'</label>'+
      '<div class="photo-row">'+
        '<div class="photo-preview" id="pf_photoPreview">'+(existingPhoto ? '<img src="'+escapeHtml(existingPhoto)+'">' : '👤')+'</div>'+
        '<div class="photo-btns">'+
          '<button type="button" id="pf_choosePhoto">'+t('photoChoose')+'</button>'+
          '<button type="button" id="pf_removePhoto" style="'+(existingPhoto?'':'display:none;')+'">'+t('photoRemove')+'</button>'+
        '</div>'+
        '<input type="file" id="pf_photoFile" accept="image/*" style="display:none;">'+
      '</div></div>';
  }

  function wirePhotoRow(existingPhoto){
    pendingPhoto = existingPhoto ? { dataUrl: existingPhoto, blob: null, existing: true } : null;
    document.getElementById('pf_choosePhoto').onclick = function(){ document.getElementById('pf_photoFile').click(); };
    document.getElementById('pf_photoFile').onchange = function(e){
      var file = e.target.files[0];
      if(!file) return;
      resizeImage(file, 220, function(blob, dataUrl){
        if(!blob){ toast(t('photoReadFail')); return; }
        pendingPhoto = { blob: blob, dataUrl: dataUrl };   // was: pendingPhoto = dataUrl
        document.getElementById('pf_photoPreview').innerHTML = '<img src="'+dataUrl+'">';
        document.getElementById('pf_removePhoto').style.display = '';
      });
    };
    document.getElementById('pf_removePhoto').onclick = function(){
      pendingPhoto = null;
      document.getElementById('pf_photoPreview').innerHTML = '👤';
      document.getElementById('pf_removePhoto').style.display = 'none';
    };
  }


  /* ---- Person profile sheet (tap a card) ---- */
  function relRow(labelKey, people){
    var items = (people || []).filter(Boolean);
    if(!items.length) return '';
    var chips = items.map(function(pp){
      return '<button class="rel-chip" data-profile="'+escapeHtml(pp.id)+'">'+escapeHtml(fullNameOf(pp))+'</button>';
    }).join('');
    return '<div class="prof-rel"><span class="prof-rel-lbl">'+t(labelKey)+'</span><div class="prof-rel-chips">'+chips+'</div></div>';
  }
  function openProfile(id){
    var p = getPerson(id); if(!p) return;
    var other = ownName(p, state.lang === 'ar' ? 'en' : 'ar');
    var deceased = isDeceased(p);
    var av = avatarInnerHtml(p, (p.gender==='f' ? '👩' : '👨'));
    var lines = '';
    if(p.birthDate) lines += '<div class="prof-line">🎂 <b>'+t('profileBirth')+':</b> '+escapeHtml(fmtDate(p.birthDate))+
      (!deceased && ageYears(p.birthDate)!==null ? ' <span class="prof-dim">('+t('profileAge')+' '+escapeHtml(ageText(ageYears(p.birthDate)))+')</span>' : '')+'</div>';
    if(deceased && p.deathDate) lines += '<div class="prof-line">🕊 <b>'+t('profileDeath')+':</b> '+escapeHtml(fmtDate(p.deathDate))+' · '+t('inMemory')+
      (lifespanText(p.birthDate,p.deathDate) ? ' <span class="prof-dim">('+escapeHtml(lifespanText(p.birthDate,p.deathDate))+')</span>' : '')+'</div>';
    else if(deceased) lines += '<div class="prof-line">🕊 '+t('inMemory')+'</div>';
    if(p.residence) lines += '<div class="prof-line">📍 '+escapeHtml(p.residence)+'</div>';
    if(p.bio) lines += '<div class="prof-bio">'+escapeHtml(p.bio)+'</div>';
    var spouses = (p.spouseIds||[]).map(getPerson);
    var children = (p.childrenIds||[]).map(getPerson);
    // Family links (project 2): owner-only create + revoke; a linked badge shows
    // which other family this person is tied to, for every member to see.
    var isOwnerCloud = !!(window.__ftCloud && window.__ftCloud.isOwner && window.__ftCloud.isOwner());
    // Not while viewing another tree — listLinks() is the OWN tree's links, wrong context there.
    var myLinks = (!window.__ftInLinkedView || !window.__ftInLinkedView()) && window.__ftCloud && window.__ftCloud.listLinks
      ? window.__ftCloud.listLinks().filter(function(l){ return l.localPersonId === id; }) : [];
    var linkBadges = myLinks.map(function(l){
      // Only the grant-holders (the two linking owners) can actually read the other
      // tree; showing "View tree" to a non-owner member would always hit linkViewGone.
      var canView = isOwnerCloud;
      return '<div class="prof-link-badge"'+(canView ? ' data-view-tree="'+escapeHtml(l.remoteTreeId)+'" data-view-person="'+escapeHtml(l.remotePersonId)+'"' : '')+'>'+
             '🔗 '+t('linkedToFamily')+' «'+escapeHtml(famLabel(l.remoteFamilyName))+'»'+
             (canView ? ' <span class="prof-link-view">'+t('linkViewBtn')+' ›</span>' : '')+
             (isOwnerCloud ? ' <button class="prof-link-revoke" data-link="'+escapeHtml(l.linkId)+'">'+t('linkRevokeBtn')+'</button>' : '')+
             '</div>';
    }).join('');
    var linkBtn = isOwnerCloud
      ? '<button class="primary-btn" id="prof_link" style="background:var(--teal);">🔗 '+t('linkToFamilyBtn')+'</button>' : '';
    var actions = canEditCloud
      ? '<button class="primary-btn" id="prof_edit">✎ '+t('profileEdit')+'</button>'+
        '<button class="primary-btn" id="prof_addchild" style="background:var(--teal);">＋ '+t('profileAddChild')+'</button>'
      : '';
    openSheet(
      '<div class="prof-head"><div class="prof-av">'+av+'</div>'+
        '<div class="prof-head-main"><div class="prof-name">'+escapeHtml(fullNameOf(p))+'</div>'+
        (other ? '<div class="prof-name-alt">'+escapeHtml(other)+'</div>' : '')+
        '<div class="gen-badge">'+genLabel(genOfPerson(id))+'</div></div></div>'+
      '<div class="prof-nasab">'+
        '<div class="prof-nasab-head"><span class="prof-nasab-label">🧬 '+t('nasabLabel')+'</span>'+
          '<button class="prof-nasab-copy" id="prof_copy">📋 '+t('nasabCopyBtn')+'</button></div>'+
        '<div class="prof-nasab-text" id="prof_nasab_text">'+escapeHtml(nasabChain(id))+'</div>'+
      '</div>'+
      (linkBadges ? '<div class="prof-links">'+linkBadges+'</div>' : '')+
      '<div class="prof-body">'+ (lines||'') +
        relRow('relFather', [fatherOfPerson(p)]) +
        relRow('relMother', [motherOfPerson(p)]) +
        relRow('relSpouse', spouses) +
        relRow('relChildren', children) +
      '</div>'+
      '<div class="prof-actions">'+actions+
        '<button class="primary-btn" id="prof_center" style="background:var(--emerald);">🎯 '+t('profileCenter')+'</button>'+
        '<button class="primary-btn" id="prof_kin" style="background:var(--plum);">🔗 '+t('profileKinship')+'</button>'+
        '<button class="primary-btn" id="prof_share" style="background:var(--gold);">📤 '+t('profileShare')+'</button>'+
        linkBtn+
      '</div>'
    );
    fillPhotoRefs(document.getElementById('sheet'));   // resolve profile avatar + relatives' Storage photos
    sheetBody.querySelectorAll('[data-profile]').forEach(function(b){ b.onclick = function(){ openProfile(b.getAttribute('data-profile')); }; });
    var pe = document.getElementById('prof_edit'); if(pe) pe.onclick = function(){ openPersonForm('edit', id); };
    var pa = document.getElementById('prof_addchild'); if(pa) pa.onclick = function(){ openPersonForm('child', id); };
    var pcopy = document.getElementById('prof_copy'); if(pcopy) pcopy.onclick = function(){ copyNasab(id); };
    var pc = document.getElementById('prof_center'); if(pc) pc.onclick = function(){ centerTreeOn(id); };
    document.getElementById('prof_kin').onclick = function(){ closeSheet(); startKinship(); };
    document.getElementById('prof_share').onclick = function(){ shareProfileImage(id); };
    var plink = document.getElementById('prof_link');
    if(plink) plink.onclick = function(){ window.__ftCloud.requestLink(id, p.name, state.familyName); };
    sheetBody.querySelectorAll('.prof-link-revoke').forEach(function(b){
      b.onclick = function(){ if(confirm(t('linkRevokeConfirm'))){ window.__ftCloud.revokeLink(b.getAttribute('data-link')); closeSheet(); } };
    });
    sheetBody.querySelectorAll('.prof-link-badge[data-view-tree]').forEach(function(badge){
      badge.addEventListener('click', function(e){
        if(e.target.closest('.prof-link-revoke')) return;   // revoke handled separately
        var tid = badge.getAttribute('data-view-tree'), pid = badge.getAttribute('data-view-person');
        closeSheet();
        if(window.__ftCloud && window.__ftCloud.viewLinkedTree) window.__ftCloud.viewLinkedTree(tid, pid);
      });
    });
  }

  // Approver sheet (project 2): owner B sees who A wants to link, searches their
  // own tree for the matching person Y, confirms, and approveLink mirrors both
  // sides. Called by cloud.js when a signed-in owner opens a `#link=` token.
  window.__ftOpenLinkApproval = function(req){
    if(!(window.__ftCloud && window.__ftCloud.isOwner && window.__ftCloud.isOwner())){ toast(t('linkOwnerOnly')); return; }
    openSheet('<h3>'+t('linkApproveTitle')+'</h3>'+
      '<div class="context">'+tf('linkApproveIntro', { name: escapeHtml(famLabel(req.localPersonName)), family: escapeHtml(famLabel(req.localFamilyName)) })+'</div>'+
      '<div class="field"><input type="text" id="lk_search" placeholder="'+escapeHtml(t('linkPickPerson'))+'"></div>'+
      '<div class="lk-results" id="lk_results"></div>');
    var input = document.getElementById('lk_search'), results = document.getElementById('lk_results');
    input.addEventListener('input', function(){
      var q = this.value.trim().toLowerCase(); results.innerHTML = '';
      if(!q) return;
      var ids = Object.keys(state.people).filter(function(pid){ return fullNameOf(state.people[pid]).toLowerCase().indexOf(q) !== -1; }).slice(0, 8);
      results.innerHTML = ids.map(function(pid){ return '<button class="lk-result" data-id="'+escapeHtml(pid)+'">'+escapeHtml(fullNameOf(state.people[pid]))+'</button>'; }).join('');
      results.querySelectorAll('.lk-result').forEach(function(b){
        b.onclick = function(){
          var yid = b.getAttribute('data-id');
          if(!confirm(tf('linkConfirm', { y: fullNameOf(state.people[yid]), x: famLabel(req.localPersonName) }))) return;
          // Only close the sheet and clear #link= once the write actually succeeds;
          // on failure approveLink has already alerted and the sheet stays open to retry.
          window.__ftCloud.approveLink(req, yid, state.familyName).then(function(ok){
            if(ok){
              closeSheet();
              try{ history.replaceState(null, '', location.pathname + location.search); }catch(e){}
            }
          });
        };
      });
    });
    input.focus();
  };

  // Copy a person's full name (already the nasab as typed) + family name for
  // sharing (e.g. in WhatsApp). Clipboard API with a hidden-textarea fallback for
  // older in-app webviews where navigator.clipboard is unavailable.
  // Build a classical nasab chain by climbing the PATERNAL line and taking each
  // ancestor's given (first) name, joined with بن/بنت — e.g. «محمد بن أمين بن أحمد
  // الوزير». We take the first token of each name because the stored name already
  // carries the full nasab; concatenating whole names would duplicate it.
  function givenName(p){ return (ownName(p, state.lang) || '').trim().split(/\s+/)[0] || ''; }
  function nasabChain(id){
    var p = getPerson(id); if(!p) return '';
    var chain = givenName(p);
    var linkFirst = (p.gender === 'f') ? t('nasabBint') : t('nasabIbn');
    var cur = fatherOfPerson(p), guard = 0, first = true;
    while(cur && guard++ < 20){
      var g = givenName(cur);
      if(g){ chain += ' ' + (first ? linkFirst : t('nasabIbn')) + ' ' + g; first = false; }
      cur = fatherOfPerson(cur);
    }
    var fam = famNameOf().trim();
    // Append the family name unless the chain already ends with it.
    if(fam && chain.indexOf(fam) === -1) chain += ' ' + fam;
    return chain;
  }
  function copyNasab(id){
    var p = getPerson(id); if(!p) return;
    var txt = nasabChain(id) || fullNameOf(p);
    function done(){ toast(t('nasabCopied')); }
    function fallback(){
      try{
        var ta = document.createElement('textarea');
        ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.focus(); ta.select();
        document.execCommand('copy'); document.body.removeChild(ta);
        done();
      }catch(e){ toast(t('nasabCopyFail')); }
    }
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(txt).then(done, fallback);
    } else { fallback(); }
  }

  /* ---- Share a person as an elegant image (canvas — supports Arabic fonts) ---- */
  function _roundRect(g,x,y,w,h,r){ g.beginPath(); g.moveTo(x+r,y); g.arcTo(x+w,y,x+w,y+h,r); g.arcTo(x+w,y+h,x,y+h,r); g.arcTo(x,y+h,x,y,r); g.arcTo(x,y,x+w,y,r); g.closePath(); }
  function _wrap(g,text,x,y,maxW,lh){
    var words = String(text).split(/\s+/), line = '';
    for(var i=0;i<words.length;i++){
      var test = line ? (line+' '+words[i]) : words[i];
      if(g.measureText(test).width > maxW && line){ g.fillText(line,x,y); y += lh; line = words[i]; }
      else line = test;
    }
    if(line){ g.fillText(line,x,y); y += lh; }
    return y;
  }
  async function buildProfileCanvas(id){
    var p = getPerson(id); if(!p) return null;
    try { if(document.fonts && document.fonts.ready) await document.fonts.ready; } catch(e){}
    var W = 1080, H = 1350, cx = W/2;
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var g = cv.getContext('2d');
    var bg = g.createLinearGradient(0,0,0,H); bg.addColorStop(0,'#FBF4E2'); bg.addColorStop(1,'#EFE0C0');
    g.fillStyle = bg; g.fillRect(0,0,W,H);
    g.strokeStyle = 'rgba(184,134,45,0.55)'; g.lineWidth = 4; _roundRect(g,30,30,W-60,H-60,28); g.stroke();
    g.textAlign = 'center'; g.direction = 'rtl';
    // famNameOf() already carries the "عائلة " prefix (baked in at creation) and is
    // shown as-is everywhere else — prepending it again doubled the word ("عائلة عائلة …").
    var fam = famNameOf().trim();
    g.fillStyle = '#8A6A2A'; g.font = "700 34px Amiri"; g.fillText(fam || t('appName'), cx, 112);
    // portrait
    var cy = 330, r = 150;
    g.save(); g.beginPath(); g.arc(cx,cy,r,0,Math.PI*2); g.closePath();
    g.fillStyle = p.gender==='f' ? '#F3E9D6' : '#E9F1EA'; g.fill();
    // Resolve the photo source: legacy base64 directly, or a Storage path via URL.
    var ps = ftPhotoSource(p);
    var photoSrc = ps.kind === 'base64' ? ps.value
                 : ps.kind === 'path' && window.__ftPhotos ? await window.__ftPhotos.resolveURL(ps.value).catch(function(){ return null; })
                 : null;
    var drewPhoto = false;
    if(photoSrc){
      var img = new Image();   // photoSrc is a base64 data URL (same-origin, no canvas taint)
      await new Promise(function(res){ img.onload = res; img.onerror = res; img.src = photoSrc; });
      if(img.width){ g.clip(); g.drawImage(img, cx-r, cy-r, r*2, r*2); drewPhoto = true; }
    }
    g.restore();
    // If there was no photo OR it failed to load (width 0), draw the emoji so the
    // shared card is never a blank portrait.
    if(!drewPhoto){ g.font = "150px serif"; g.fillStyle = '#0F5B4B'; g.fillText(p.gender==='f'?'👩':'👨', cx, cy+54); }
    g.strokeStyle = '#B8862D'; g.lineWidth = 8; g.beginPath(); g.arc(cx,cy,r,0,Math.PI*2); g.stroke();
    var y = 560;
    g.fillStyle = '#2B2118'; g.font = "700 60px Amiri"; y = _wrap(g, fullNameOf(p), cx, y, W-160, 70);
    var en = ownName(p,'en'); if(en){ g.fillStyle = '#5C4C3B'; g.font = "400 34px Cairo"; g.fillText(en, cx, y+4); y += 54; }
    g.fillStyle = '#8A6A2A'; g.font = "700 30px Cairo"; g.fillText(genLabel(genOfPerson(id)), cx, y+6); y += 64;
    g.strokeStyle = 'rgba(184,134,45,0.45)'; g.lineWidth = 2; g.beginPath(); g.moveTo(190,y); g.lineTo(W-190,y); g.stroke(); y += 46;
    g.fillStyle = '#2B2118'; g.font = "400 34px Cairo";
    function row(txt){ if(txt){ y = _wrap(g, txt, cx, y, W-160, 46) + 14; } }
    if(p.birthDate) row('🎂 ' + fmtDate(p.birthDate) + (!isDeceased(p) && ageYears(p.birthDate)!=null ? (' (' + ageText(ageYears(p.birthDate)) + ')') : ''));
    if(isDeceased(p)) row('🕊 ' + (p.deathDate ? fmtDate(p.deathDate)+' · ' : '') + t('inMemory') + (lifespanText(p.birthDate,p.deathDate) ? (' (' + lifespanText(p.birthDate,p.deathDate) + ')') : ''));
    if(p.residence) row('📍 ' + p.residence);
    if(p.bio){ g.fillStyle = '#5C4C3B'; g.font = "400 30px Cairo"; y = _wrap(g, p.bio, cx, y+6, W-190, 42) + 14; }
    g.fillStyle = '#0F5B4B'; g.font = "700 32px Amiri"; g.fillText('🌳 شجرة العائلة', cx, H-72);
    return cv;
  }
  window.__ftBuildProfileCanvas = buildProfileCanvas;

  async function shareProfileImage(id){
    var p = getPerson(id); if(!p) return;
    toast(t('shareGenerating'));
    var cv = await buildProfileCanvas(id); if(!cv) return;
    cv.toBlob(function(blob){
      if(!blob) return;
      var file = new File([blob], 'family-card.png', { type:'image/png' });
      if(navigator.canShare && navigator.canShare({ files:[file] })){
        navigator.share({ files:[file], title: fullNameOf(p) }).catch(function(){});
        return;
      }
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a'); a.href = url; a.download = 'family-card.png';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function(){ URL.revokeObjectURL(url); }, 4000);
      toast(t('shareDownloaded'));
    }, 'image/png');
  }

  // The active tree's id lives in cloud.js module scope; it exposes a getter
  // on window.__ftCloud rather than a global, since only the cloud module
  // knows it (local-only mode has no tree id at all).
  function currentTreeIdForSave(){
    return (window.__ftCloud && window.__ftCloud.getTreeId && window.__ftCloud.getTreeId()) || null;
  }

  function openPersonForm(mode, targetId){
    var isEdit = mode === 'edit';
    var target = getPerson(targetId);
    var titleTxt = mode === 'child' ? t('addChildTitle') : (mode === 'spouse' ? t('addSpouseTitle') : t('editTitle'));
    var contextTxt = mode === 'child' ? tf('contextChild', {name: escapeHtml(fullNameOf(target))})
      : mode === 'spouse' ? tf('contextSpouse', {name: escapeHtml(fullNameOf(target))})
      : tf('contextEdit', {name: escapeHtml(fullNameOf(target))});

    openSheet(
      '<h3>'+titleTxt+'</h3>'+
      '<div class="context">'+contextTxt+'</div>'+
      '<div class="field"><label>'+(mode==='child' ? t('firstNameLabel') : t('nameLabel'))+' (عربي)</label><input type="text" id="pf_name_ar" dir="rtl" placeholder="'+(mode==='child' ? t('firstNamePh') : t('namePh'))+'" value="'+(isEdit ? escapeHtml(ownName(target,'ar')) : '')+'"></div>'+
      '<div class="field"><label>'+t('nameEnLabel')+'</label><input type="text" id="pf_name_en" dir="ltr" placeholder="e.g. Khaled" value="'+(isEdit ? escapeHtml(ownName(target,'en')) : '')+'"></div>'+
      (mode==='child' ? '<div class="name-preview" id="pf_fullPreview"></div>' : '')+
      '<div class="field"><label>'+t('genderLabel')+'</label>'+
        '<div class="gender-toggle">'+
          '<button type="button" id="pf_male" class="'+(!isEdit || target.gender==='m' ? 'active-m':'')+'">'+t('male')+'</button>'+
          '<button type="button" id="pf_female" class="'+(isEdit && target.gender==='f' ? 'active-f':'')+'">'+t('female')+'</button>'+
        '</div>'+
      '</div>'+
      (isEdit ? photoRowHtml(target.photo) : '') +
      (isEdit ? '<div class="field"><label>'+t('birthLabel')+'</label><input type="date" id="pf_birth" value="'+escapeHtml(target.birthDate||'')+'"></div>' : '') +
      (isEdit ? '<div class="field"><label>'+t('deathLabel')+'</label><input type="date" id="pf_death" value="'+escapeHtml(target.deathDate||'')+'"></div>' : '') +
      (isEdit ? '<div class="keep-open-row"><input type="checkbox" id="pf_deceased"'+(isDeceased(target)?' checked':'')+'><label for="pf_deceased">🕊 '+t('deceasedLabel')+'</label></div>' : '') +
      (isEdit ? '<div class="field"><label>'+t('residenceLabel')+'</label><input type="text" id="pf_residence" placeholder="'+t('residencePh')+'" value="'+escapeHtml(target.residence||'')+'"></div>' : '') +
      (isEdit ? '<div class="field"><label>'+t('bioLabel')+'</label><textarea id="pf_bio" rows="3" placeholder="'+t('bioPh')+'">'+escapeHtml(target.bio||'')+'</textarea></div>' : '') +
      (mode === 'child' ? '<div class="keep-open-row"><input type="checkbox" id="pf_keep" checked><label for="pf_keep">'+t('keepAdding')+'</label></div>' : '') +
      '<button class="primary-btn" id="pf_save">'+t('saveBtn')+'</button>'
    );

    var gender = isEdit ? target.gender : 'm';
    document.getElementById('pf_male').onclick = function(){ gender='m'; this.className='active-m'; document.getElementById('pf_female').className=''; };
    document.getElementById('pf_female').onclick = function(){ gender='f'; this.className='active-f'; document.getElementById('pf_male').className=''; };
    if(isEdit) wirePhotoRow(target.photo);
    /* A child is nasab'd to the FATHER and attached to the couple's blood-line
       member (so it renders) — never to whichever card was tapped. */
    var childCtx = mode === 'child' ? coupleContext(targetId) : null;
    var fatherPerson = (childCtx && childCtx.fatherId) ? getPerson(childCtx.fatherId) : null;
    var arIn = document.getElementById('pf_name_ar');
    var enIn = document.getElementById('pf_name_en');
    // English follows the Arabic transliteration until the user edits it by hand.
    var enTouched = isEdit && !!ownName(target, 'en');
    enIn.addEventListener('input', function(){ enTouched = true; });
    function refreshName(){
      if(!enTouched) enIn.value = window.ftTranslit ? window.ftTranslit(arIn.value) : arIn.value;
      if(mode === 'child'){
        var preview = document.getElementById('pf_fullPreview'); if(!preview) return;
        if(!fatherPerson){ preview.textContent = t('childNeedsFather'); return; }
        var chain = fullNameOf(fatherPerson);            // father's full nasab (current language)
        var full = [arIn.value.trim()].concat(chain ? chain.split(' ') : []).filter(Boolean).join(' ');
        preview.textContent = arIn.value.trim() ? (t('fullNamePreview') + ' ' + full) : '';
      }
    }
    arIn.addEventListener('input', refreshName);
    refreshName();
    arIn.focus();

    document.getElementById('pf_save').onclick = async function(){
      var ar = document.getElementById('pf_name_ar').value.trim();
      var en = document.getElementById('pf_name_en').value.trim();
      if(!ar || !en){ toast(t('toastNameRequired')); return; }
      var nm = { ar: ar, en: en };
      if(mode === 'child'){
        // A child's stored name is the full nasab: first name + the father's full name.
        var fAr = fatherPerson ? ownName(fatherPerson, 'ar') : '';
        var fEn = fatherPerson ? ownName(fatherPerson, 'en') : '';
        addChild(childCtx.anchorId, {
          ar: (fAr ? (ar + ' ' + fAr) : ar).trim(),
          en: (fEn ? (en + ' ' + fEn) : en).trim()
        }, gender);
      }
      else if(mode === 'spouse') addSpouse(targetId, nm, gender);
      else {
        // Resolve the photo to store: a freshly-picked blob is uploaded to Storage
        // and stored as a path; an unchanged existing photo keeps whatever it had.
        var photoUpdate = {};
        if(pendingPhoto === null){
          photoUpdate = { photoPath: null, photo: null };   // removed
          // Best-effort delete the Storage file too: the path is deterministic, so
          // leaving it means a "removed" photo stays readable by any tree member.
          var existingPerson = getPerson(targetId);
          if(existingPerson && existingPerson.photoPath && window.__ftPhotos){
            window.__ftPhotos.deletePhoto(existingPerson.photoPath).catch(function(e){ try{ console.warn('photo delete failed', e && e.code); }catch(_){}; });
          }
        } else if(pendingPhoto && pendingPhoto.blob){        // newly picked
          var treeIdForSave = currentTreeIdForSave();
          if(treeIdForSave && window.__ftPhotos){
            toast(t('photoUploading'));
            try{
              var path = window.ftPhotoPaths.person(treeIdForSave, targetId);
              await window.__ftPhotos.uploadPhoto(path, pendingPhoto.dataUrl);
              photoUpdate = { photoPath: path, photo: null };
            }catch(err){
              toast(t('photoUploadFail'));
              return;   // do not save the person if the upload failed
            }
          } else {
            // No cloud tree (local-only): keep base64 so the save still works offline.
            photoUpdate = { photo: pendingPhoto.dataUrl, photoPath: null };
          }
        }
        // else: existing unchanged -> leave photoPath/photo out of the update entirely

        updatePerson(targetId, Object.assign({
          name: nm, gender: gender,
          birthDate: document.getElementById('pf_birth').value || null,
          deathDate: document.getElementById('pf_death').value || null,
          residence: document.getElementById('pf_residence').value.trim(),
          bio: document.getElementById('pf_bio').value.trim(),
          deceased: document.getElementById('pf_deceased').checked
        }, photoUpdate));
      }
      toast(t('toastSaved'));
      var keepOpen = mode === 'child' && document.getElementById('pf_keep') && document.getElementById('pf_keep').checked;
      if(keepOpen){ openPersonForm('child', targetId); } else { closeSheet(); }
    };
  }

  function openDeleteConfirm(id){
    var p = getPerson(id);
    var n = countDescendants(id);
    var warn = n > 0 ? tf('deleteWarnN', {n: n}) : t('deleteWarnNone');
    openSheet(
      '<h3>'+tf('deleteTitle', {name: escapeHtml(fullNameOf(p))})+'</h3>'+
      '<div class="confirm-box"><p>'+warn+'</p>'+
        '<div class="confirm-actions">'+
          '<button class="btn-cancel" id="cf_cancel">'+t('deleteCancel')+'</button>'+
          '<button class="btn-danger" id="cf_ok">'+t('deleteConfirm')+'</button>'+
        '</div></div>'
    );
    document.getElementById('cf_cancel').onclick = closeSheet;
    document.getElementById('cf_ok').onclick = function(){ deletePerson(id); closeSheet(); toast(t('toastDeleted')); };
  }

  /* ============== Kinship finder ============== */
  var kinshipMode = false;   // false | 'pick1' | 'pick2'
  var kinshipA = null;

  function startKinship(){
    if(!state.rootId){ toast(t('emptyTitle')); return; }
    kinshipMode = 'pick1'; kinshipA = null;
    document.body.classList.add('kinship-mode');
    showTab('tree');
    updateKinshipBanner();
  }
  function clearKinHighlights(){
    document.querySelectorAll('.card.kin-a, .card.kin-b').forEach(function(c){ c.classList.remove('kin-a', 'kin-b'); });
  }
  function endKinship(keepHighlights){
    kinshipMode = false; kinshipA = null;
    document.body.classList.remove('kinship-mode');
    var el = document.getElementById('kinshipBanner'); if(el) el.remove();
    if(keepHighlights !== true) clearKinHighlights();
    if(fanMode) renderFan();   // clear the fan's pick highlight (unless the lit path takes over)
  }
  function kinCard(id){ return document.querySelector('.card[data-id="'+(window.CSS&&CSS.escape?CSS.escape(id):id)+'"]'); }
  function updateKinshipBanner(){
    var el = document.getElementById('kinshipBanner');
    if(!el){
      el = document.createElement('div'); el.id = 'kinshipBanner'; el.className = 'kinship-banner';
      document.body.appendChild(el);
    }
    var msg = kinshipMode === 'pick1' ? t('kinshipPick1') : t('kinshipPick2');
    el.innerHTML = '<span>'+escapeHtml(msg)+'</span><button type="button" id="kinCancel">'+t('kinshipCancel')+'</button>';
    document.getElementById('kinCancel').onclick = endKinship;
  }
  function pickKinship(id){
    if(!getPerson(id)) return;
    if(kinshipMode === 'pick1'){
      kinshipA = id; kinshipMode = 'pick2';
      var card = kinCard(id); if(card) card.classList.add('kin-a');
      if(fanMode) renderFan();   // show the first pick on the wheel
      updateKinshipBanner();
    } else if(kinshipMode === 'pick2'){
      if(id === kinshipA){ return; }
      var card2 = kinCard(id); if(card2) card2.classList.add('kin-b');
      var aId = kinshipA;
      endKinship(true);            // keep both highlights while the result shows
      showKinshipResult(aId, id);
    }
  }
  /* ---- Lit relationship path on the tree (Family-Archive-style) ---- */
  function applyLitClasses(){
    document.querySelectorAll('.card.kin-lit, .card.kin-end-a, .card.kin-end-b').forEach(function(c){ c.classList.remove('kin-lit','kin-end-a','kin-end-b'); });
    document.body.classList.toggle('kin-lighting', !!litPath);   // dims the tree's own connectors so the path pops
    if(!litPath) return;
    var endA = litEnds ? litEnds[0] : null, endB = litEnds ? litEnds[1] : null;
    litPath.forEach(function(id){
      var c = kinCard(id); if(!c) return;
      // The two chosen people get a distinct tinted background + halo (A emerald, B gold);
      // everyone between them gets the path glow.
      if(id === endA) c.classList.add('kin-end-a');
      else if(id === endB) c.classList.add('kin-end-b');
      else c.classList.add('kin-lit');
    });
  }
  function clearLitPath(){
    litPath = null; litEnds = null;
    applyLitClasses();
    var bar = document.getElementById('kinPathBar'); if(bar) bar.remove();
    if(fanMode) renderFan(); else drawLinks();
  }
  function lightKinshipPath(ids){
    if(!ids || ids.length < 2) return;
    litPath = new Set(ids);
    litEnds = [ids[0], ids[ids.length - 1]];
    // On the fan: just re-draw it with the path lit (no tree layout needed).
    if(fanMode){ renderFan(); showLitBar(ids.length); return; }
    // On the normal tree: expand any collapsed ancestor so every card renders, then glow.
    var changed = false;
    ids.forEach(function(id){
      var cur = getPerson(id), guard = 0;
      while(cur && guard++ < 128){ if(cur.collapsed){ cur.collapsed = false; changed = true; } cur = getPerson(cur.parentId); }
    });
    if(changed){ scheduleSave(); render(); }
    showTab('tree');
    setTimeout(function(){
      applyLitClasses();
      drawLinks();
      showLitBar(ids.length);
      var first = kinCard(ids[0]); if(first) first.scrollIntoView({ behavior:'smooth', block:'center', inline:'center' });
    }, 140);
  }
  function showLitBar(n){
    var bar = document.getElementById('kinPathBar');
    if(!bar){ bar = document.createElement('div'); bar.id = 'kinPathBar'; bar.className = 'kin-path-bar'; document.body.appendChild(bar); }
    // Keep the worded relationship on screen alongside the lit diagram: «B» is <term> to «A».
    var relHtml = '';
    if(litEnds && litEnds.length === 2 && window.ftKinship){
      var A = litEnds[0], B = litEnds[1];
      var term = window.ftKinship(state.people, A, B, state.lang);
      var nameA = ownName(getPerson(A), state.lang) || fullNameOf(getPerson(A));
      var nameB = ownName(getPerson(B), state.lang) || fullNameOf(getPerson(B));
      relHtml = '<span class="kpb-rel">🔗 «'+escapeHtml(nameB)+'» <span class="kpb-term">'+escapeHtml(term)+'</span> '+t('kinshipTo')+' «'+escapeHtml(nameA)+'»</span>';
    } else {
      relHtml = '<span class="kpb-rel">'+escapeHtml(tf('kinPathBar', { n: localeDigits(n) }))+'</span>';
    }
    bar.innerHTML = relHtml + '<button type="button" id="kinPathClearBtn">'+t('kinPathClear')+'</button>';
    document.getElementById('kinPathClearBtn').onclick = clearLitPath;
  }

  function showKinshipResult(aId, bId){
    var A = getPerson(aId), B = getPerson(bId);
    var rel = (window.ftKinship ? window.ftKinship(state.people, aId, bId, state.lang) : '');
    // Use the pronoun matching B's gender only (هو for male, هي for female):
    //   «B»  هو/هي  ——  [term]  ——  لـ «A»
    var verb = (state.lang === 'en') ? 'is' : (B.gender === 'f' ? 'هي' : 'هو');
    var dotA = '<span class="kin-dot kin-dot-a"></span>';
    var dotB = '<span class="kin-dot kin-dot-b"></span>';
    var pathIds = (window.ftKinship && window.ftKinship.path) ? window.ftKinship.path(state.people, aId, bId) : null;
    var lightBtn = (pathIds && pathIds.length > 1)
      ? '<button class="primary-btn" id="kin_light" style="margin-bottom:10px; background:var(--gold); color:var(--ink);">'+t('kinLightBtn')+'</button>'
      : '';
    openSheet(
      '<h3>🔗 '+t('kinshipTitle')+'</h3>'+
      '<div class="kin-result">'+
        '<div class="kin-name">'+dotB+'<b>'+escapeHtml(fullNameOf(B))+'</b> <span class="kin-verb">'+verb+'</span></div>'+
        '<div class="kin-term">'+escapeHtml(rel)+'</div>'+
        '<div class="kin-name">'+t('kinshipTo')+' '+dotA+'<b>'+escapeHtml(fullNameOf(A))+'</b></div>'+
      '</div>'+
      lightBtn+
      '<button class="primary-btn" id="kin_close">'+t('kinshipClose')+'</button>'
    );
    var kl = document.getElementById('kin_light');
    if(kl) kl.onclick = function(){ closeSheet(); endKinship(); lightKinshipPath(pathIds); };
    document.getElementById('kin_close').onclick = closeSheet;
  }
  window.__ftStartKinship = startKinship;

  document.getElementById('treeRoot').addEventListener('click', function(e){
    if(kinshipMode){
      var picked = e.target.closest('.card');
      if(picked && picked.dataset.id){ e.stopPropagation(); pickKinship(picked.dataset.id); }
      return;
    }
    var btn = e.target.closest('[data-act]');
    if(!btn){
      // Tapping the card body (not an action control) opens the person profile.
      var card = e.target.closest('.card');
      if(card && card.dataset.id) openProfile(card.dataset.id);
      return;
    }
    var act = btn.dataset.act, id = btn.dataset.id;
    if(act === 'child') openPersonForm('child', id);
    else if(act === 'spouse') openPersonForm('spouse', id);
    else if(act === 'edit') openPersonForm('edit', id);
    else if(act === 'delete') openDeleteConfirm(id);
    else if(act === 'toggle') toggleCollapse(id);
    else if(act === 'moveleft') moveSibling(id, -1);
    else if(act === 'moveright') moveSibling(id, 1);
  });

  document.getElementById('createRootBtn').addEventListener('click', function(){
    var name = document.getElementById('rootName').value.trim();
    var spouse = document.getElementById('rootSpouseName').value.trim();
    if(!name){ toast(t('toastNameRequired')); return; }
    createRoot(name, spouse);
    toast(t('toastRootCreated'));
  });

  var titleEl = document.getElementById('familyTitle');
  titleEl.addEventListener('blur', function(){
    var v = titleEl.textContent.trim() || t('appName');
    if(typeof state.familyName!=='object'||!state.familyName) state.familyName={ar:'',en:''};
    state.familyName[state.lang] = v;
    titleEl.textContent = v; scheduleSave();
  });
  titleEl.addEventListener('keydown', function(e){ if(e.key === 'Enter'){ e.preventDefault(); titleEl.blur(); } });

  document.getElementById('printBtn').addEventListener('click', function(){ showTab('tree'); window.print(); });
  /* Print: reset zoom to 1 and redraw the connector lines against the print
     layout (chrome hidden, stage expanded) so lines and cards line up on paper.
     The lines are absolutely-positioned from getBoundingClientRect, so they must
     be recomputed for the exact printed layout, not the on-screen zoomed one. */
  /* Smart print: measure the whole tree, pick the orientation that suits its
     shape, and scale it down (CSS zoom, which shrinks the layout box too so it
     paginates correctly) until the ENTIRE tree fits one page — never printing
     just a slice. Lines are redrawn against the scaled layout so they align. */
  function ftInjectPrintPage(sizeDims, marginMm){
    var st = document.getElementById('ftPrintPage');
    if(!st){ st = document.createElement('style'); st.id = 'ftPrintPage'; document.head.appendChild(st); }
    st.textContent = '@page{ size: ' + sizeDims + '; margin: ' + marginMm + 'mm; }';
  }
  function ftPreparePrint(){
    window.__ftPrevZoom = zoom;
    window.__ftWasDark = document.documentElement.classList.contains('dark');
    document.documentElement.classList.remove('dark'); // print on the light manuscript palette
    document.body.classList.remove('tree-immersive');
    document.body.classList.add('printing');
    zoom = 1; applyZoom();
    var canvas = document.getElementById('canvas');
    canvas.style.zoom = '';                       // measure natural size (title is inside, so it's included)
    var natW = canvas.scrollWidth  || canvas.getBoundingClientRect().width;
    var natH = canvas.scrollHeight || canvas.getBoundingClientRect().height;
    if(!natW || !natH) return;
    /* Fit the whole tree onto one A4 page, measured in real mm (not guessed px),
       with a generous margin so nothing clips, and centered on the page. */
    var landscape = natW >= natH;                 // wide tree -> landscape, tall -> portrait
    var PXMM = 96 / 25.4;                          // ~3.7795 px per mm @96dpi
    var marginMm = 10;
    var pageWmm = (landscape ? 297 : 210) - marginMm * 2;
    var pageHmm = (landscape ? 210 : 297) - marginMm * 2;
    var pageW = pageWmm * PXMM, pageH = pageHmm * PXMM;
    var scale = Math.min(pageW / natW, pageH / natH, 1) * 0.92; // 0.92 safety so edges never clip
    ftInjectPrintPage(landscape ? '297mm 210mm' : '210mm 297mm', marginMm);
    canvas.style.zoom = scale;                     // scales visual AND layout box
    canvas.style.margin = '0 auto';                // center the tree horizontally on the page
    drawLinks();                                   // realign lines at the scaled layout
  }
  function ftRestoreAfterPrint(){
    document.body.classList.remove('printing');
    if(window.__ftWasDark) document.documentElement.classList.add('dark');
    var c = document.getElementById('canvas'); c.style.zoom = ''; c.style.margin = '';
    zoom = window.__ftPrevZoom || 1; applyZoom();
    requestAnimationFrame(drawLinks);
  }
  window.addEventListener('beforeprint', ftPreparePrint);
  window.addEventListener('afterprint', ftRestoreAfterPrint);

  document.getElementById('exportBtn').addEventListener('click', function(){
    var blob = new Blob([JSON.stringify(state, null, 2)], {type:'application/json'});
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = (famNameOf() || t('appName')) + '.json';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast(t('toastBackup'));
  });

  document.getElementById('importBtn').addEventListener('click', function(){ document.getElementById('importFile').click(); });
  document.getElementById('restoreBtnEmpty').addEventListener('click', function(){ document.getElementById('importFile').click(); });
  document.getElementById('importFile').addEventListener('change', function(e){
    var file = e.target.files[0];
    if(!file) return;
    var reader = new FileReader();
    reader.onload = function(ev){
      try{
        var parsed = JSON.parse(ev.target.result);
        if(!parsed || typeof parsed.people !== 'object') throw new Error('bad file');
        parsed.lang = (parsed.lang === 'en' || parsed.lang === 'ar') ? parsed.lang : state.lang;
        Object.keys(parsed.people).forEach(function(id){ migratePerson(parsed.people[id]); });
        state = parsed;
        scheduleSave(); applyLang(); render();
        toast(t('toastImported'));
      }catch(err){ toast(t('toastImportError')); }
    };
    reader.onerror = function(){ toast(t('toastImportError')); };
    reader.readAsText(file);
    e.target.value = '';
  });

  document.getElementById('resetBtn').addEventListener('click', function(){
    openSheet(
      '<h3>'+t('resetTitle')+'</h3>'+
      '<div class="confirm-box"><p>'+t('resetDesc')+'</p>'+
        '<div class="confirm-actions">'+
          '<button class="btn-cancel" id="rs_cancel">'+t('deleteCancel')+'</button>'+
          '<button class="btn-danger" id="rs_ok">'+t('resetConfirm')+'</button>'+
        '</div></div>'
    );
    document.getElementById('rs_cancel').onclick = closeSheet;
    document.getElementById('rs_ok').onclick = function(){
      state = { rootId: null, familyName: '', people: {}, lang: state.lang };
      scheduleSave(); render(); closeSheet();
    };
  });

  document.getElementById('menuBtn').addEventListener('click', function(){
    openSheet(
      '<h3>'+t('menuTitle')+'</h3>'+
      '<div class="context">'+t('menuDesc')+'</div>'+
      '<button class="primary-btn" id="mn_image" style="margin-bottom:10px; background:var(--gold);">'+t('menuImage')+'</button>'+
      '<button class="primary-btn" id="mn_export" style="margin-bottom:10px;">'+t('menuExport')+'</button>'+
      (canEditCloud ? '<button class="primary-btn" id="mn_import" style="margin-bottom:10px; background:var(--teal);">'+t('menuImport')+'</button>' : '') +
      (canEditCloud ? '<button class="primary-btn" id="mn_hidden" style="margin-bottom:10px; background:var(--plum);">'+t('menuHidden')+'</button>' : '') +
      (canEditCloud ? '<button class="primary-btn" id="mn_deceased" style="margin-bottom:10px; background:var(--ink-soft);">'+t('menuMarkDeceased')+'</button>' : '') +
      (canEditCloud ? '<button class="primary-btn" id="mn_reset" style="background:var(--danger);">'+t('menuReset')+'</button>' : '') +
      (canEditCloud && window.__ftCloud ? '<button class="primary-btn" id="mn_invite" style="margin-top:10px; background:var(--teal);">'+t('menuInvite')+'</button>' : '') +
      (window.__ftCloud && window.__ftCloud.isOwner && window.__ftCloud.isOwner() ? '<button class="primary-btn" id="mn_links" style="margin-top:10px; background:var(--plum);">🔗 '+t('linksMgrTitle')+'</button>' : '')
    );
    document.getElementById('mn_image').onclick = function(){ exportTreeImage(); };
    document.getElementById('mn_export').onclick = function(){ closeSheet(); document.getElementById('exportBtn').click(); };
    if(canEditCloud){
      document.getElementById('mn_import').onclick = function(){ closeSheet(); document.getElementById('importBtn').click(); };
      document.getElementById('mn_hidden').onclick = function(){ showHiddenReview(); };
      document.getElementById('mn_deceased').onclick = function(){ showMarkDeceased(); };
      document.getElementById('mn_reset').onclick = function(){ closeSheet(); document.getElementById('resetBtn').click(); };
    }
    if(canEditCloud && window.__ftCloud && window.__ftCloud.createInvite){
      var invBtn = document.getElementById('mn_invite');
      if(invBtn) invBtn.onclick = function(){ closeSheet(); window.__ftCloud.createInvite('editor'); };
    }
    var lmBtn = document.getElementById('mn_links');
    if(lmBtn) lmBtn.onclick = function(){ if(window.__ftCloud && window.__ftCloud.showLinksManager) window.__ftCloud.showLinksManager(); };
  });

  function applyZoom(){
    // CSS `zoom` (not transform:scale) so the layout box shrinks WITH the
    // visual at zoom<1. With transform:scale the unscaled layout box stayed
    // full-width, leaving huge empty horizontal scroll margins that made
    // mouse drag-to-pan feel frozen left/right. `zoom` makes the scrollable
    // area equal the visible tree, so panning tracks content on both axes.
    // (The print path already relies on `zoom` for the same reason.)
    var canvas = document.getElementById('canvas');
    canvas.style.transform = 'none';
    canvas.style.zoom = zoom;
    document.getElementById('zoomLabel').textContent = Math.round(zoom*100)+'%';
  }

  // Lazy-load a script once (used for the on-demand image exporter so html2canvas
  // — a sizable lib — never loads until the user actually asks for a poster).
  function loadScriptOnce(src, integrity){
    return new Promise(function(resolve, reject){
      if(window.html2canvas) return resolve();
      var s = document.createElement('script');
      s.src = src;
      // Subresource Integrity: the browser refuses to run the file unless its
      // bytes match this hash, so a compromised CDN can't inject code into an app
      // that holds family data + Firebase auth. crossOrigin is required for SRI.
      if(integrity){ s.integrity = integrity; s.crossOrigin = 'anonymous'; }
      s.onload = function(){ resolve(); }; s.onerror = function(){ reject(new Error('load failed')); };
      document.head.appendChild(s);
    });
  }
  // Export the whole tree as a PNG poster. Photos are data: URLs so the canvas is
  // never tainted; the image is downloaded locally and never sent anywhere.
  var exportingImage = false;
  async function exportTreeImage(){
    if(exportingImage) return;
    if(!state.rootId){ toast(t('emptyTitle')); return; }
    exportingImage = true;
    closeSheet();
    toast(t('imgExporting'));
    try{
      await loadScriptOnce(
        'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
        'sha384-ZZ1pncU3bQe8y31yfZdMFdSpttDoPmOZg2wguVK9almUodir1PghgT0eY7Mrty8H'
      );
    }catch(e){ toast(t('imgExportFail')); exportingImage = false; return; }
    var canvasEl = document.getElementById('canvas');
    var prevZoom = zoom; zoom = 1; applyZoom(); drawLinks();
    await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(r); }); });
    try{
      // Keep detail readable: scale up small trees (crisp), but cap the LONGEST
      // side near 12000px so a huge/wide tree stays within canvas memory limits
      // while still being sharp enough to zoom into. (The old flat downgrade to
      // scale 1 on wide trees is what made big posters an unreadable strip.)
      var maxDim = Math.max(canvasEl.scrollWidth, canvasEl.scrollHeight) || 1;
      var sc = Math.max(1, Math.min(3, 12000 / maxDim));
      var bg = (getComputedStyle(document.body).getPropertyValue('--paper') || '#F2E9D8').trim() || '#F2E9D8';
      var out = await window.html2canvas(canvasEl, { backgroundColor: bg, scale: sc, logging: false, useCORS: true });
      var a = document.createElement('a');
      a.href = out.toDataURL('image/png');
      a.download = 'شجرة-' + (famNameOf().trim() || 'العائلة') + '.png';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      toast(t('imgExportDone'));
    }catch(e){ toast(t('imgExportFail')); }
    zoom = prevZoom; applyZoom(); drawLinks();
    exportingImage = false;
  }
  window.__ftExportTreeImage = exportTreeImage;
  (function wireViewToggle(){
    var tBtn = document.getElementById('viewTree'), fBtn = document.getElementById('viewFan');
    if(tBtn){ tBtn.textContent = t('viewTreeBtn'); tBtn.onclick = function(){ setTreeView('tree'); }; }
    if(fBtn){ fBtn.textContent = t('viewFanBtn'); fBtn.onclick = function(){ setTreeView('fan'); }; }
  })();
  document.getElementById('zoomIn').addEventListener('click', function(){ zoom = Math.min(1.6, zoom + 0.1); applyZoom(); requestAnimationFrame(drawLinks); });
  document.getElementById('zoomOut').addEventListener('click', function(){ zoom = Math.max(0.4, zoom - 0.1); applyZoom(); requestAnimationFrame(drawLinks); });

  /* ---- Pinch-to-zoom (two-finger touch gesture) ---- */
  (function(){
    var stageEl = document.getElementById('stage');
    var pinch = null;

    function touchDist(t1, t2){
      var dx = t1.clientX - t2.clientX, dy = t1.clientY - t2.clientY;
      return Math.sqrt(dx*dx + dy*dy);
    }

    stageEl.addEventListener('touchstart', function(e){
      if(e.touches.length === 2){
        pinch = { startDist: touchDist(e.touches[0], e.touches[1]), startZoom: zoom };
      }
    }, { passive: true });

    stageEl.addEventListener('touchmove', function(e){
      if(e.touches.length === 2 && pinch){
        e.preventDefault();
        var dist = touchDist(e.touches[0], e.touches[1]);
        var ratio = dist / pinch.startDist;
        zoom = Math.min(1.6, Math.max(0.4, pinch.startZoom * ratio));
        applyZoom();
        requestAnimationFrame(drawLinks);
      }
    }, { passive: false });

    stageEl.addEventListener('touchend', function(e){
      if(e.touches.length < 2) pinch = null;
    }, { passive: true });
    stageEl.addEventListener('touchcancel', function(){ pinch = null; }, { passive: true });
  })();

  /* ---- Mouse drag-to-pan + Ctrl/⌘-wheel zoom (desktop, no touchscreen) ----
     The stage is an overflow:auto container, so panning just moves its scroll
     position — works at any zoom without coordinate math. Panning only starts
     on EMPTY space (not on a card), so pressing a card still opens its profile
     and only the gaps between cards are a drag handle. Because the drag starts
     off every card, the browser's trailing click lands on a shared ancestor
     (never a card), so no profile opens after a pan — no click-swallow needed. */
  (function(){
    var stageEl = document.getElementById('stage');
    if(!stageEl) return;
    var down = null;        // {x,y,scrollL,scrollT} while a drag is armed
    var curX = 0, curY = 0; // latest pointer position during a drag
    var rafId = 0;

    // Apply the scroll once per animation frame, not once per mousemove event.
    // mousemove can fire far faster than the screen refreshes; writing scrollLeft
    // on every event makes the pan feel choppy, while batching to the frame makes
    // horizontal drag as smooth as the native wheel scroll.
    function panFrame(){
      rafId = 0;
      if(!down) return;
      stageEl.scrollLeft = down.scrollL - (curX - down.x);
      stageEl.scrollTop  = down.scrollT - (curY - down.y);
    }

    stageEl.addEventListener('mousedown', function(e){
      if(e.button !== 0) return;              // left button only
      if(e.target.closest('.card')) return;   // card press = open profile, not pan
      down = { x: e.clientX, y: e.clientY, scrollL: stageEl.scrollLeft, scrollT: stageEl.scrollTop };
      curX = e.clientX; curY = e.clientY;
      stageEl.classList.add('panning');
    });

    window.addEventListener('mousemove', function(e){
      if(!down) return;
      e.preventDefault();
      curX = e.clientX; curY = e.clientY;
      if(!rafId) rafId = requestAnimationFrame(panFrame);
    });

    window.addEventListener('mouseup', function(){
      if(!down) return;
      down = null;
      if(rafId){ cancelAnimationFrame(rafId); rafId = 0; }
      stageEl.classList.remove('panning');
    });

    // Ctrl/⌘ + wheel zooms (toward the buttons' step); plain wheel keeps the
    // native scroll, which is genuinely useful on a tall tree.
    stageEl.addEventListener('wheel', function(e){
      if(!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      var step = e.deltaY < 0 ? 0.1 : -0.1;
      zoom = Math.min(1.6, Math.max(0.4, Math.round((zoom + step) * 10) / 10));
      applyZoom();
      requestAnimationFrame(drawLinks);
    }, { passive: false });
  })();

  load();
})();
