program OnCareHelpContextCli;
{$APPTYPE CONSOLE}
uses SysUtils, OnCareHelpContext;
var Info:WideString;Key,ErrorText:string;
begin
 // Only synthetic fixture paths are supplied by isolated integration tests.
 if ParamCount<>2 then begin WriteLn('Usage: OnCareHelpContextCli fixture.txt API_URL');Halt(2);end;
 if not ReadOnCareDeptInfo(ParamStr(1),Info,ErrorText) then begin WriteLn('FILE_ERROR');Halt(3);end;
 if not GetOnCareHelpKey(WideString(ParamStr(2)),Info,Key,ErrorText,True) then
  begin WriteLn(ErrorText);Halt(4);end;
 WriteLn('CONTEXT_OK');Key:='';
end.
