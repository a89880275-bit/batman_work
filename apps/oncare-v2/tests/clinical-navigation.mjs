// Follow the visible Clinical Workspace menus; no test-only product shortcuts.
export async function clickUserAction(page,label){const target=page.locator('.user-menu-body').getByRole('button',{name:label,exact:true});if(!(await target.isVisible()))await page.getByLabel('사용자 메뉴',{exact:true}).click();await target.click();}
export async function notificationAction(page,label,action='click'){
 const target=page.locator('.notification-controls').getByRole('button',{name:label,exact:true,includeHidden:action==='wait'});
 if(action==='wait')await target.waitFor({state:'attached'});
 if(!(await page.locator('.notification-menu').evaluate(el=>el.open)))await page.getByLabel('알림 메뉴',{exact:true}).click();
 if(action==='wait')await target.waitFor();else if(action==='focus')await target.focus();else await target.click();
}
export async function clickWorkspaceMenu(page,label){const nav=page.locator('.sidebar'),button=nav.getByRole('button',{name:label,exact:true});if(await page.evaluate(()=>innerWidth<=1024)&&!(await page.locator('.clinical-shell').evaluate(el=>el.classList.contains('mobile-nav-open'))))await page.getByRole('button',{name:'사이드바 접기 및 펼치기'}).click();const group=button.locator('..');if(!(await group.evaluate(el=>el.open)))await group.locator('summary').click();await button.click();}
