unit OnCareDeptInfo;
interface
uses Windows, SysUtils, Classes, DateUtils;
function UpdateDeptInfo(const FileName, DeptCode, DeptName, IP, PCName: string;
  RetentionDays: Integer): Boolean;
implementation
function SafeField(const S: string): Boolean;
begin Result := (S <> '') and (Pos('|',S)=0) and (Pos(#13,S)=0) and (Pos(#10,S)=0); end;
function Stamp(D: TDateTime): string;
begin Result := FormatDateTime('yyyymmddhhnnss',D); end;
function ParseStamp(const S: string): TDateTime;
begin
 if Length(S)<>14 then raise Exception.Create('Invalid timestamp');
 Result:=EncodeDate(StrToInt(Copy(S,1,4)),StrToInt(Copy(S,5,2)),StrToInt(Copy(S,7,2)))+
 EncodeTime(StrToInt(Copy(S,9,2)),StrToInt(Copy(S,11,2)),StrToInt(Copy(S,13,2)),0);
end;
function UpdateDeptInfo(const FileName, DeptCode, DeptName, IP, PCName: string;
  RetentionDays: Integer): Boolean;
var Lock: THandle; F: TFileStream; Rows,OutRows,Parts: TStringList;
 Bytes,Line,Temp: string; I,J: Integer; Updated: Boolean;
begin
 Result:=False; Lock:=INVALID_HANDLE_VALUE; Rows:=nil; OutRows:=nil; Parts:=nil; Temp:='';
 try
  { ANSI EMR fields require Windows Korean code page 949. File is UTF-8 BOM. }
  if GetACP<>949 then Exit;
  if not(SafeField(DeptCode) and SafeField(DeptName) and SafeField(IP) and SafeField(PCName)) then Exit;
  if (RetentionDays<1) or (RetentionDays>3650) then Exit;
  ForceDirectories(ExtractFilePath(FileName));
  Lock:=CreateFile(PChar(FileName+'.lock'),GENERIC_READ or GENERIC_WRITE,0,nil,OPEN_ALWAYS,FILE_ATTRIBUTE_NORMAL,0);
  if Lock=INVALID_HANDLE_VALUE then Exit;
  Rows:=TStringList.Create; OutRows:=TStringList.Create; Parts:=TStringList.Create;
  if FileExists(FileName) then begin
   F:=TFileStream.Create(FileName,fmOpenRead or fmShareDenyWrite);
   try
    if F.Size>1048576 then raise Exception.Create('File too large');
    SetLength(Bytes,F.Size); if Length(Bytes)>0 then F.ReadBuffer(Bytes[1],Length(Bytes));
   finally F.Free; end;
   if Copy(Bytes,1,3)<>#$EF#$BB#$BF then raise Exception.Create('Expected UTF-8 BOM');
   Rows.Text:=UTF8Decode(Copy(Bytes,4,MaxInt));
  end;
  Updated:=False;
  for I:=0 to Rows.Count-1 do begin
   Line:=Rows[I]; if Line='' then Continue;
   Parts.Clear; J:=Pos('|',Line);
   while J>0 do begin Parts.Add(Copy(Line,1,J-1)); Delete(Line,1,J); J:=Pos('|',Line); end;
   Parts.Add(Line); if Parts.Count<>5 then raise Exception.Create('Invalid record');
   if ParseStamp(Parts[4])>Now+1 then raise Exception.Create('Invalid future timestamp');
   if SameText(Parts[0],DeptCode) then begin
    if not Updated then OutRows.Add(DeptCode+'|'+DeptName+'|'+IP+'|'+PCName+'|'+Stamp(Now));
    Updated:=True;
   end else if ParseStamp(Parts[4])>=Now-RetentionDays then begin
    { Reject duplicate old codes rather than destroy an ambiguous file. }
    for J:=0 to OutRows.Count-1 do
     if Copy(OutRows[J],1,Pos('|',OutRows[J])-1)=Parts[0] then raise Exception.Create('Duplicate department');
    OutRows.Add(Rows[I]);
   end;
  end;
  if not Updated then OutRows.Add(DeptCode+'|'+DeptName+'|'+IP+'|'+PCName+'|'+Stamp(Now));
  Bytes:=#$EF#$BB#$BF+UTF8Encode(WideString(OutRows.Text));
  Temp:=FileName+'.'+IntToStr(GetCurrentProcessId)+'.'+IntToStr(GetTickCount)+'.tmp';
  F:=TFileStream.Create(Temp,fmCreate);
  try if Length(Bytes)>0 then F.WriteBuffer(Bytes[1],Length(Bytes)); FlushFileBuffers(F.Handle); finally F.Free; end;
  if not MoveFileEx(PChar(Temp),PChar(FileName),MOVEFILE_REPLACE_EXISTING or MOVEFILE_WRITE_THROUGH) then RaiseLastOSError;
  Temp:='';Result:=True;
 except Result:=False; end;
 if Temp<>'' then DeleteFile(Temp);
 Parts.Free;OutRows.Free;Rows.Free;if Lock<>INVALID_HANDLE_VALUE then CloseHandle(Lock);
end;
end.
