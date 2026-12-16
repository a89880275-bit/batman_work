unit OnCareDeptInfoReader;
interface
uses Windows, SysUtils, Classes;
const DefaultDeptInfoPath = 'C:\DEV\TEMP\DEPT_INFO.txt';
type
 TOnCareDeptInfo = record
  DeptCode, DeptName, IPAddress, PCName: WideString;
  LastLogin: TDateTime;
 end;
 TOnCareDeptInfos = array of TOnCareDeptInfo;
function ReadDeptInfoCp949(const FileName: string; out Rows: TOnCareDeptInfos;
 out ErrorText: string): Boolean;
function BuildEmrLaunchJson(const RequestID, CurrentDeptCode: WideString;
 const Rows: TOnCareDeptInfos): UTF8String;
implementation
function Decode949(const Bytes: AnsiString): WideString;
var N,M: Integer; Back: AnsiString; UsedDefault: BOOL;
begin
 Result:='';if Bytes='' then Exit;
 N:=MultiByteToWideChar(949,8,PChar(Bytes),Length(Bytes),nil,0);
 if N=0 then raise Exception.Create('Invalid CP949 bytes');
 SetLength(Result,N);
 if MultiByteToWideChar(949,8,PChar(Bytes),Length(Bytes),PWideChar(Result),N)<>N then
  raise Exception.Create('CP949 decode failed');
 UsedDefault:=False;
 M:=WideCharToMultiByte(949,0,PWideChar(Result),N,nil,0,nil,@UsedDefault);
 if (M=0) or UsedDefault then raise Exception.Create('Invalid CP949 mapping');
 SetLength(Back,M);UsedDefault:=False;
 if WideCharToMultiByte(949,0,PWideChar(Result),N,PChar(Back),M,nil,@UsedDefault)<>M then
  raise Exception.Create('CP949 round trip failed');
 if UsedDefault or (Back<>Bytes) then raise Exception.Create('Noncanonical CP949 bytes');
end;
function TrimWide(const S: WideString): WideString;
var A,B: Integer;
begin A:=1;B:=Length(S);while (A<=B) and (S[A]<=' ') do Inc(A);
 while (B>=A) and (S[B]<=' ') do Dec(B);Result:=Copy(S,A,B-A+1);end;
procedure CheckField(const S: WideString; MaxLen: Integer);
var I: Integer;
begin
 if (S='') or (Length(S)>MaxLen) then raise Exception.Create('Missing or oversized field');
 for I:=1 to Length(S) do if (Ord(S[I])<32) or (S[I]='|') then
  raise Exception.Create('Invalid field characters');
end;
function ValidCode(const S: WideString): Boolean;
var I: Integer;
begin
 Result:=False;if (S='') or (Length(S)>48) then Exit;
 for I:=1 to Length(S) do
  if (Ord(S[I])>127) or not (Char(Ord(S[I])) in ['A'..'Z','a'..'z','0'..'9','_','-']) then Exit;
 Result:=True;
end;
function ParseLogin(const S: WideString): TDateTime;
var I: Integer; A: string;
begin
 if (Length(S)<>19) or (S[5]<>'-') or (S[8]<>'-') or (S[11]<>' ') or
  (S[14]<>':') or (S[17]<>':') then raise Exception.Create('Expected yyyy-mm-dd hh:nn:ss');
 for I:=1 to 19 do if not (I in [5,8,11,14,17]) then
  if (S[I]<'0') or (S[I]>'9') then raise Exception.Create('Invalid login timestamp');
 A:=string(S);Result:=EncodeDate(StrToInt(Copy(A,1,4)),StrToInt(Copy(A,6,2)),StrToInt(Copy(A,9,2)))+
  EncodeTime(StrToInt(Copy(A,12,2)),StrToInt(Copy(A,15,2)),StrToInt(Copy(A,18,2)),0);
end;
function ValidIPv4(const S: WideString): Boolean;
var I,N,Parts,Digits: Integer;
begin
 Result:=False;N:=0;Parts:=0;Digits:=0;
 for I:=1 to Length(S)+1 do begin
  if (I>Length(S)) or (S[I]='.') then begin
   if (Digits=0) or (Digits>3) or (N>255) then Exit;
   Inc(Parts);N:=0;Digits:=0;
  end else begin
   if (S[I]<'0') or (S[I]>'9') then Exit;
   Inc(Digits);N:=N*10+Ord(S[I])-Ord('0');if Digits>3 then Exit;
  end;
 end;
 Result:=Parts=4;
end;
function ParseRow(const Bytes: AnsiString): TOnCareDeptInfo;
var S: WideString; Fields: array[0..4] of WideString; I,Start,K: Integer;
begin
 S:=Decode949(Bytes);Start:=1;K:=0;
 for I:=1 to Length(S) do if S[I]='|' then begin
  if K>=4 then raise Exception.Create('Expected five fields');
  Fields[K]:=TrimWide(Copy(S,Start,I-Start));Inc(K);Start:=I+1;
 end;
 if K<>4 then raise Exception.Create('Expected five fields');
 Fields[4]:=TrimWide(Copy(S,Start,MaxInt));
 if not ValidCode(Fields[0]) then raise Exception.Create('Invalid department code');
 CheckField(Fields[1],100);CheckField(Fields[2],45);CheckField(Fields[3],150);
 if not ValidIPv4(Fields[2]) then raise Exception.Create('Expected IPv4 reference address');
 Result.DeptCode:=Fields[0];Result.DeptName:=Fields[1];Result.IPAddress:=Fields[2];
 Result.PCName:=Fields[3];Result.LastLogin:=ParseLogin(Fields[4]);
end;
function ReadDeptInfoCp949(const FileName: string; out Rows: TOnCareDeptInfos;
 out ErrorText: string): Boolean;
var F:TFileStream; Bytes,Line:AnsiString; I,Start,J,K,Count:Integer;
 Row,Temp:TOnCareDeptInfo;
begin
 Result:=False;ErrorText:='';SetLength(Rows,0);
 try
  F:=TFileStream.Create(FileName,fmOpenRead or fmShareDenyWrite);
  try
   if (F.Size=0) or (F.Size>1048576) then raise Exception.Create('Empty or oversized file');
   SetLength(Bytes,F.Size);F.ReadBuffer(Bytes[1],Length(Bytes));
  finally F.Free;end;
  if (Copy(Bytes,1,3)=#$EF#$BB#$BF) or (Copy(Bytes,1,2)=#$FF#$FE) or
   (Copy(Bytes,1,2)=#$FE#$FF) then raise Exception.Create('Expected CP949 without BOM');
  for I:=1 to Length(Bytes) do begin
   if (Bytes[I]=#10) and ((I=1) or (Bytes[I-1]<>#13)) then raise Exception.Create('Expected CRLF');
   if (Bytes[I]=#13) and ((I=Length(Bytes)) or (Bytes[I+1]<>#10)) then raise Exception.Create('Expected CRLF');
  end;
  I:=1;Start:=1;Count:=0;
  while I<=Length(Bytes)+1 do begin
   if (I>Length(Bytes)) or (Bytes[I]=#13) then begin
    Line:=Copy(Bytes,Start,I-Start);
    if Line<>'' then begin
     Inc(Count);if Count>1000 then raise Exception.Create('Too many records');
     Row:=ParseRow(Line);K:=-1;
     for J:=0 to Length(Rows)-1 do if UpperCase(string(Rows[J].DeptCode))=UpperCase(string(Row.DeptCode)) then K:=J;
     if K<0 then begin
      if Length(Rows)>=50 then raise Exception.Create('Too many department candidates');
      K:=Length(Rows);SetLength(Rows,K+1);Rows[K]:=Row;
     end else if Row.LastLogin>Rows[K].LastLogin then Rows[K]:=Row;
    end;
    Inc(I,2);Start:=I;
   end else Inc(I);
  end;
  if Length(Rows)=0 then raise Exception.Create('No department records');
  for I:=1 to Length(Rows)-1 do begin
   J:=I;while (J>0) and (Rows[J].LastLogin>Rows[J-1].LastLogin) do begin
    Temp:=Rows[J-1];Rows[J-1]:=Rows[J];Rows[J]:=Temp;Dec(J);
   end;
  end;
  Result:=True;
 except
  SetLength(Rows,0);ErrorText:='Department reference file unavailable or invalid. Use read-only HELP login.';
 end;
end;
function QuoteJson(const S:WideString):WideString;
var I,N:Integer;
begin
 Result:='"';for I:=1 to Length(S) do begin
  N:=Ord(S[I]);case N of
   34:Result:=Result+'\"';92:Result:=Result+'\\';
  else if N<32 then Result:=Result+'\u'+WideString(IntToHex(N,4))
  else Result:=Result+S[I];end;
 end;Result:=Result+'"';
end;
function BuildEmrLaunchJson(const RequestID, CurrentDeptCode: WideString;
 const Rows: TOnCareDeptInfos): UTF8String;
var S,Code:WideString; I,Selected:Integer;
begin
 CheckField(RequestID,80);if Length(Rows)=0 then raise Exception.Create('No department candidates');
 Code:=CurrentDeptCode;if Code='' then Code:=Rows[0].DeptCode;
 Selected:=-1;for I:=0 to Length(Rows)-1 do if Rows[I].DeptCode=Code then Selected:=I;
 if Selected<0 then raise Exception.Create('Current department absent from reference file');
 S:='{"schema_version":"1","request_id":'+QuoteJson(RequestID)+',"current_department_code":'+QuoteJson(Code)+',"department_candidates":[';
 for I:=0 to Length(Rows)-1 do begin
  if I>0 then S:=S+',';
  S:=S+'{"department_code":'+QuoteJson(Rows[I].DeptCode)+',"department_name":'+QuoteJson(Rows[I].DeptName)+',"last_login_at":'+QuoteJson(WideString(FormatDateTime('yyyy-mm-dd"T"hh:nn:ss"+09:00"',Rows[I].LastLogin)))+'}';
 end;
 S:=S+'],"pc":{"computer_name":'+QuoteJson(Rows[Selected].PCName)+',"ip_address":'+QuoteJson(Rows[Selected].IPAddress)+'}}';
 Result:=UTF8Encode(S);
end;
end.
