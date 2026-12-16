program OnCareEmrDemo;
{$APPTYPE CONSOLE}
uses SysUtils, ActiveX, OnCareEmrDemoMain, OnCareDeptInfo, OnCareEmrLink;
begin
 CoInitialize(nil);
 try RunDemo; finally CoUninitialize; end;
end.
