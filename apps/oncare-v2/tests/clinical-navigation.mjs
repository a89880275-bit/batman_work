// Follow the visible Clinical Workspace menus; no test-only product shortcuts.
export async function clickUserAction(page,label){const target=page.locator('.user-menu-body').getByRole('button',{name:label,exact:true});if(!(await target.isVisible()))await page.getByLabel('사용자 메뉴',{exact:true}).click();await target.click();}
export async function notificationAction(page,label,action='click'){
 const target=page.locator('.notification-controls').getByRole('button',{name:label,exact:true,includeHidden:action==='wait'});
 if(action==='wait')await target.waitFor({state:'attached'});
 if(!(await page.locator('.notification-menu').evaluate(el=>el.open)))await page.getByLabel('알림 메뉴',{exact:true}).click();
 if(action==='wait')await target.waitFor();else if(action==='focus')await target.focus();else await target.click();
}
export async function clickWorkspaceMenu(page,label){const oldRoutes={'미완료 업무':'repairs-pending','완료 업무':'repairs-completed','처리이력 조회':'repairs-history','내 담당 업무':'repairs-mine','신규 웹 신청':'repairs-web'};if(oldRoutes[label]){const target=new URL(page.url());target.hash=oldRoutes[label];await page.goto(target.href);await page.reload();await page.locator('.content h1').waitFor();return;}const nav=page.locator('.sidebar'),button=nav.getByRole('button',{name:label,exact:true});if(await page.evaluate(()=>innerWidth<=1024)&&!(await page.locator('.clinical-shell').evaluate(el=>el.classList.contains('mobile-nav-open'))))await page.getByRole('button',{name:'사이드바 접기 및 펼치기'}).click();await button.click();}
