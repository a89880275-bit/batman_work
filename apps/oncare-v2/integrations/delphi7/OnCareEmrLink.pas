unit OnCareEmrLink;
interface
uses Windows, SysUtils, Classes, WinSock, ShellAPI, ComObj, Variants;
function ComputerName: string;
procedure ListHospitalIPs(const Prefix: string; Values: TStrings);
function LaunchOnCare(const InternalAPI, OneRequestEMRGrant, ExpectedWebOrigin: string;
  out ErrorText: string): Boolean;
function ValidateOnCareLaunchURL(const URL, ExpectedWebOrigin: string): Boolean;
function RequestOnCareFromDeptFile(const InternalAPI, OneRequestEMRGrant,
 ExpectedWebOrigin, DeptInfoPath: string; out LaunchURL, ErrorText: string): Boolean;
function LaunchOnCareFromDeptFile(const InternalAPI, OneRequestEMRGrant,
 ExpectedWebOrigin, DeptInfoPath: string; out ErrorText: string): Boolean;
function OpenOnCareReadOnly(const ExpectedWebOrigin: string): Boolean;
implementation
uses OnCareDeptInfoReader;
function ComputerName: string;
var B: array[0..255] of Char; N: DWORD;
begin N:=SizeOf(B);if GetComputerName(B,N) then Result:=B else Result:='';end;
type TIPRow=packed record Addr,Idx,Mask,Broadcast,Reasm: DWORD; U1,U2: Word; end;
function GetIpAddrTable(Table: Pointer; var Size: DWORD; Sort: LongBool): DWORD; stdcall; external 'iphlpapi.dll';
procedure ListHospitalIPs(const Prefix: string; Values: TStrings);
var Size,Count,I: DWORD; P,Cur: Pointer; Row: TIPRow; A: TInAddr; S: string;
begin
 Values.Clear;Size:=0;GetIpAddrTable(nil,Size,False);if Size=0 then Exit;GetMem(P,Size);
 try
  if GetIpAddrTable(P,Size,False)<>0 then Exit;Count:=PDWORD(P)^;Cur:=Pointer(DWORD(P)+4);
  if Count=0 then Exit;
  for I:=0 to Count-1 do begin
   Move(Cur^,Row,SizeOf(Row));A.S_addr:=Row.Addr;S:=string(inet_ntoa(A));
   if (Copy(S,1,4)<>'127.') and (S<>'0.0.0.0') and (Prefix<>'') and (Pos(Prefix,S)=1) then
    if Values.IndexOf(S)<0 then Values.Add(S);
   Cur:=Pointer(DWORD(Cur)+SizeOf(Row));
  end;
 finally FreeMem(P);end;
 { More than one match: ask user/admin. Never silently choose first adapter. }
end;
function LaunchOnCare(const InternalAPI, OneRequestEMRGrant, ExpectedWebOrigin: string;
 out ErrorText: string): Boolean;
var H: OleVariant; URL: string;
begin
 Result:=False;ErrorText:='';
 try
  if (Pos('https://',LowerCase(InternalAPI))<>1) or
     (Pos('https://',LowerCase(ExpectedWebOrigin))<>1) then raise Exception.Create('HTTPS required');
  if (OneRequestEMRGrant='') or (Pos(#13,OneRequestEMRGrant)>0) or (Pos(#10,OneRequestEMRGrant)>0) then
   raise Exception.Create('A live EMR grant is required');
  H:=CreateOleObject('WinHttp.WinHttpRequest.5.1');
  H.SetTimeouts(3000,3000,3000,5000);H.Open('POST',InternalAPI,False);
  H.Option[6]:=False; { Disable redirects. Do not bypass certificate validation. }
  H.SetRequestHeader('Content-Type','application/octet-stream');
  H.Send(OneRequestEMRGrant);
  if H.Status<>200 then raise Exception.Create('Internal authentication rejected');
  { Proposed text/plain response contract, subject to hospital adapter approval. }
  URL:=Trim(string(H.ResponseText));
  if (Length(URL)>2048) or (Pos(ExpectedWebOrigin+'/ichacare911/help/emr-auth#token=',URL)<>1) or
     (Pos(#13,URL)>0) or (Pos(#10,URL)>0) then raise Exception.Create('Invalid launch URL');
  if ShellExecute(0,'open',PChar(URL),nil,nil,SW_SHOWNORMAL)<=32 then raise Exception.Create('Browser launch failed');
  Result:=True;
 except ErrorText:='OnCare connection failed. EMR work may continue.';end;
end;

function ValidOrigin(const S:string):Boolean;
var I:Integer;
begin
 Result:=False;if (Copy(LowerCase(S),1,8)<>'https://') or (Length(S)<9) then Exit;
 for I:=9 to Length(S) do if (Ord(S[I])<=32) or (S[I] in ['/', '\', '?', '#', '@', '%']) then Exit;
 Result:=True;
end;
function ValidateOnCareLaunchURL(const URL, ExpectedWebOrigin: string): Boolean;
var Prefix,TokenText:string;I:Integer;
begin
 Result:=False;if not ValidOrigin(ExpectedWebOrigin) then Exit;
 Prefix:=ExpectedWebOrigin+'/ichacare911/help/emr-auth#token=';
 if Copy(URL,1,Length(Prefix))<>Prefix then Exit;
 TokenText:=Copy(URL,Length(Prefix)+1,MaxInt);
 if (Length(TokenText)<32) or (Length(TokenText)>128) then Exit;
 for I:=1 to Length(TokenText) do if not (TokenText[I] in ['A'..'Z','a'..'z','0'..'9','_','-']) then Exit;
 Result:=True;
end;
function RequestOnCareFromDeptFile(const InternalAPI, OneRequestEMRGrant,
 ExpectedWebOrigin, DeptInfoPath: string; out LaunchURL, ErrorText: string): Boolean;
var Rows:TOnCareDeptInfos;Payload:UTF8String;H,Data:OleVariant;I:Integer;ID:TGUID;RequestID:string;
begin
 Result:=False;LaunchURL:='';ErrorText:='';
 try
  if (Copy(LowerCase(InternalAPI),1,8)<>'https://') or not ValidOrigin(ExpectedWebOrigin) then
   raise Exception.Create('Approved HTTPS endpoints required');
  if (OneRequestEMRGrant='') or (Length(OneRequestEMRGrant)>4096) then
   raise Exception.Create('Live EMR proof required');
  for I:=1 to Length(OneRequestEMRGrant) do
   if (Ord(OneRequestEMRGrant[I])<33) or (Ord(OneRequestEMRGrant[I])>126) then
    raise Exception.Create('Invalid EMR proof header');
  if not ReadDeptInfoCp949(DeptInfoPath,Rows,ErrorText) then Exit;
  if CreateGUID(ID)<>0 then raise Exception.Create('Request ID unavailable');
  RequestID:=GUIDToString(ID);RequestID:=Copy(RequestID,2,Length(RequestID)-2);
  Payload:=BuildEmrLaunchJson(WideString(RequestID),'',Rows);
  H:=CreateOleObject('WinHttp.WinHttpRequest.5.1');
  H.SetTimeouts(3000,3000,3000,5000);H.Open('POST',InternalAPI,False);H.Option[6]:=False;
  H.SetRequestHeader('Content-Type','application/json; charset=utf-8');H.SetRequestHeader('Accept','text/plain');
  { DRAFT bridge contract: request-scoped proof, never a fixed/shared client secret.
    Hospital authentication owner must approve/replace this proof transport before production use. }
  H.SetRequestHeader('Authorization','Bearer '+OneRequestEMRGrant);
  Data:=VarArrayCreate([0,Length(Payload)-1],varByte);
  for I:=1 to Length(Payload) do Data[I-1]:=Ord(Payload[I]);
  H.Send(Data);
  if H.Status<>200 then raise Exception.Create('Hospital authentication rejected');
  LaunchURL:=Trim(string(H.ResponseText));
  if not ValidateOnCareLaunchURL(LaunchURL,ExpectedWebOrigin) then raise Exception.Create('Invalid launch URL');
  Result:=True;
 except
  LaunchURL:='';ErrorText:='EMR link failed. Use read-only HELP login or contact IT.';
 end;
end;
function OpenOnCareReadOnly(const ExpectedWebOrigin:string):Boolean;
var URL:string;
begin
 Result:=False;if not ValidOrigin(ExpectedWebOrigin) then Exit;
 { No token: HELP clears the old session and displays the read-only login form. }
 URL:=ExpectedWebOrigin+'/ichacare911/help/emr-auth';
 Result:=ShellExecute(0,'open',PChar(URL),nil,nil,SW_SHOWNORMAL)>32;
end;
function LaunchOnCareFromDeptFile(const InternalAPI, OneRequestEMRGrant,
 ExpectedWebOrigin, DeptInfoPath:string;out ErrorText:string):Boolean;
var URL:string;
begin
 Result:=RequestOnCareFromDeptFile(InternalAPI,OneRequestEMRGrant,ExpectedWebOrigin,DeptInfoPath,URL,ErrorText);
 if Result then begin
  Result:=ShellExecute(0,'open',PChar(URL),nil,nil,SW_SHOWNORMAL)>32;
  if not Result then ErrorText:='Browser launch failed. EMR work may continue.';
 end else OpenOnCareReadOnly(ExpectedWebOrigin);
end;
end.
