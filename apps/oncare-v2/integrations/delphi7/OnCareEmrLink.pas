unit OnCareEmrLink;
interface
uses Windows, SysUtils, Classes, WinSock, ShellAPI, ComObj, Variants;
function ComputerName: string;
procedure ListHospitalIPs(const Prefix: string; Values: TStrings);
function LaunchOnCare(const InternalAPI, OneRequestEMRGrant, ExpectedWebOrigin: string;
  out ErrorText: string): Boolean;
implementation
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
end.
