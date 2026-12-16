unit OnCareHelpContext;
interface
uses Windows, SysUtils, Classes, Variants, ComObj, ActiveX, ShellAPI,
 OnCareDeptInfoReader;
function GetOnCareDeptInfo(out DeptInfo: WideString; out ErrorText: string): Boolean;
function ReadOnCareDeptInfo(const FileName: string; out DeptInfo: WideString;
 out ErrorText: string): Boolean;
function OnCareJsonEscape(const S: WideString): WideString;
function GetOnCareHelpKey(const ApiUrl, DeptInfo: WideString;
 out HelpKey: string; out ErrorText: string;
 AllowLocalTest: Boolean = False): Boolean;
function OpenOnCareHelp(const HelpKey: string): Boolean;
type
 TOnCareHelpButton = class
 private
  FBusy: Boolean;
 public
  procedure btn_OnCareClick(Sender: TObject);
 end;
implementation
function OnCareJsonEscape(const S: WideString): WideString;
var I,C: Integer;
begin
 Result:='"';
 for I:=1 to Length(S) do begin
  C:=Ord(S[I]);
  case C of
   34: Result:=Result+'\"';
   92: Result:=Result+'\\';
   0..31: Result:=Result+'\u'+WideString(IntToHex(C,4));
  else Result:=Result+S[I];
  end;
 end;
 Result:=Result+'"';
end;
function ReadOnCareDeptInfo(const FileName: string; out DeptInfo: WideString;
 out ErrorText: string): Boolean;
var Rows:TOnCareDeptInfos;I:Integer;
begin
 DeptInfo:='';Result:=ReadDeptInfoCp949(FileName,Rows,ErrorText);
 if not Result then Exit;
 for I:=0 to Length(Rows)-1 do begin
  if I>0 then DeptInfo:=DeptInfo+#13#10;
  DeptInfo:=DeptInfo+Rows[I].DeptCode+'|'+Rows[I].DeptName+'|'+
   Rows[I].IPAddress+'|'+Rows[I].PCName+'|'+
   WideString(FormatDateTime('yyyy-mm-dd hh:nn:ss',Rows[I].LastLogin));
 end;
end;
function GetOnCareDeptInfo(out DeptInfo: WideString; out ErrorText:string):Boolean;
begin Result:=ReadOnCareDeptInfo(DefaultDeptInfoPath,DeptInfo,ErrorText);end;
function ValidKey(const S:string):Boolean;
var I:Integer;
begin
 Result:=False;if Length(S)<>43 then Exit;
 for I:=1 to Length(S) do
  if not(S[I] in ['A'..'Z','a'..'z','0'..'9','_','-']) then Exit;
 Result:=True;
end;
function GetOnCareHelpKey(const ApiUrl, DeptInfo: WideString;
 out HelpKey: string; out ErrorText: string; AllowLocalTest:Boolean):Boolean;
var H,Bytes:OleVariant;Payload:UTF8String;I,Status:Integer;HR:HRESULT;S:WideString;
begin
 Result:=False;HelpKey:='';ErrorText:='';
 HR:=CoInitialize(nil);if Failed(HR) then begin ErrorText:='COM initialization failed';Exit;end;
 try
  try
   if (Copy(ApiUrl,1,8)<>'https://') and not(AllowLocalTest and
     (Copy(ApiUrl,1,17)='http://127.0.0.1:')) then
    raise Exception.Create('HTTPS required');
   if Pos('/api/v1/help/context',ApiUrl)<>Length(ApiUrl)-19 then
    raise Exception.Create('Invalid context endpoint');
   Payload:=UTF8Encode('{"deptInfo":'+OnCareJsonEscape(DeptInfo)+'}');
   if (Length(Payload)=0) or (Length(Payload)>16384) then
    raise Exception.Create('Invalid request size');
   H:=CreateOleObject('WinHttp.WinHttpRequest.5.1');
   H.SetTimeouts(3000,3000,5000,10000);H.Open('POST',ApiUrl,False);
   H.Option[6]:=False;
   H.SetRequestHeader('Content-Type','application/json; charset=utf-8');
   H.SetRequestHeader('Accept','text/plain');
   Bytes:=VarArrayCreate([0,Length(Payload)-1],varByte);
   for I:=1 to Length(Payload) do Bytes[I-1]:=Ord(Payload[I]);
   H.Send(Bytes);Status:=H.Status;
   if Status<>200 then begin
    case Status of
     400: ErrorText:='Invalid department information';
     403: ErrorText:='Hospital network access required';
     429: ErrorText:='Too many requests; please retry later';
    else ErrorText:='OnCare server error';end;
    Exit;
   end;
   S:=WideString(H.GetResponseHeader('Content-Type'));
   if Pos('text/plain',LowerCase(string(S)))<>1 then
    raise Exception.Create('Invalid content type');
   S:=H.ResponseText;
   if Length(S)<>43 then raise Exception.Create('Invalid key length');
   HelpKey:=string(S);
   if not ValidKey(HelpKey) then raise Exception.Create('Invalid key');
   Result:=True;
  except HelpKey:='';ErrorText:='OnCare connection failed';end;
 finally CoUninitialize;end;
end;
function OpenOnCareHelp(const HelpKey:string):Boolean;
var URL:string;
begin
 Result:=False;if not ValidKey(HelpKey) then Exit;
 URL:='https://ilsancha.site/ichacare911/help#context='+HelpKey;
 Result:=Integer(ShellExecute(0,'open',PChar(URL),nil,nil,SW_SHOWNORMAL))>32;
end;
procedure TOnCareHelpButton.btn_OnCareClick(Sender:TObject);
var Info:WideString;Key,ErrorText:string;
begin
 if FBusy then Exit;FBusy:=True;
 try
  if GetOnCareDeptInfo(Info,ErrorText) then
   if GetOnCareHelpKey('https://ilsancha.site/api/v1/help/context',Info,
      Key,ErrorText) then
    if OpenOnCareHelp(Key) then Exit;
  // Keyless fallback does not bypass the server-side hospital network check.
  ShellExecute(0,'open','https://ilsancha.site/ichacare911/help',nil,nil,SW_SHOWNORMAL);
 finally Key:='';Info:='';FBusy:=False;end;
end;
end.
