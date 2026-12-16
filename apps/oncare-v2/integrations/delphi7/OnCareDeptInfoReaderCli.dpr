program OnCareDeptInfoReaderCli;
{$APPTYPE CONSOLE}
uses Windows,SysUtils,Classes,OnCareDeptInfoReader,OnCareEmrLink;
var Rows:TOnCareDeptInfos;ErrorText:string;Payload:UTF8String;F:TFileStream;
 InputFile,OutputFile:string;Lock:THandle;Offset:Integer;
begin
 try
  if ParamStr(1)='--url-crlf-check' then begin
   if ValidateOnCareLaunchURL(ParamStr(2)+#13#10,ParamStr(3)) then Halt(0) else Halt(2);
  end;
  if ParamStr(1)='--url-check' then begin
   if ValidateOnCareLaunchURL(ParamStr(2),ParamStr(3)) then Halt(0) else Halt(2);
  end;
  Offset:=0;Lock:=INVALID_HANDLE_VALUE;
  if ParamStr(1)='--locked' then Offset:=1;
  if ParamCount<2+Offset then begin WriteLn('Usage: reader input.txt output.json');Halt(3);end;
  InputFile:=ParamStr(1+Offset);OutputFile:=ParamStr(2+Offset);
  if SameText(ExpandFileName(InputFile),ExpandFileName(OutputFile)) then Halt(3);
  if Offset=1 then Lock:=CreateFile(PChar(InputFile),GENERIC_READ or GENERIC_WRITE,0,nil,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,0);
  if not ReadDeptInfoCp949(InputFile,Rows,ErrorText) then begin
   if Lock<>INVALID_HANDLE_VALUE then CloseHandle(Lock);WriteLn(ErrorText);Halt(2);
  end;
  if Lock<>INVALID_HANDLE_VALUE then CloseHandle(Lock);
  Payload:=BuildEmrLaunchJson('00000000-0000-4000-8000-000000000001','',Rows);
  F:=TFileStream.Create(OutputFile,fmCreate);
  try if Length(Payload)>0 then F.WriteBuffer(Payload[1],Length(Payload));finally F.Free;end;
  WriteLn('CP949 reference parsed. UTF-8 candidate JSON written. Authentication was not performed.');
 except WriteLn('Reference parsing failed. Source file was not modified.');Halt(2);end;
end.
