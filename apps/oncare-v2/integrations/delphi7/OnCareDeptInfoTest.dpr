program OnCareDeptInfoTest;
{$APPTYPE CONSOLE}
uses Windows, SysUtils, Classes, DateUtils, OnCareDeptInfo;
var Base,FileName,Before,After,Text: string; Lines:TStringList; H:THandle; N:Integer;
function ReadRaw(const P:string):string;
var F:TFileStream;
begin F:=TFileStream.Create(P,fmOpenRead or fmShareDenyWrite);try SetLength(Result,F.Size);if F.Size>0 then F.ReadBuffer(Result[1],F.Size);finally F.Free;end;end;
procedure SaveUTF8(const P,S:string);
var B:string;F:TFileStream;
begin B:=#$EF#$BB#$BF+UTF8Encode(WideString(S));F:=TFileStream.Create(P,fmCreate);try F.WriteBuffer(B[1],Length(B));finally F.Free;end;end;
procedure Check(OK:Boolean;const LabelText:string);
begin if not OK then begin WriteLn('FAIL '+LabelText);Halt(1);end;Inc(N);WriteLn('PASS '+LabelText);end;
begin
 try
  Check(GetACP=949,'Windows code page 949');Base:=ParamStr(1);if Base='' then Halt(2);ForceDirectories(Base);FileName:=IncludeTrailingPathDelimiter(Base)+'DEPT_INFO.txt';
  Check(UpdateDeptInfo(FileName,'TEST_A','가상 외래','192.0.2.10','MOCK-PC',30),'create UTF8 reference file');
  Before:=ReadRaw(FileName);Check(Copy(Before,1,3)=#$EF#$BB#$BF,'UTF8 BOM');
  Text:=UTF8Decode(Copy(Before,4,MaxInt));Check(Pos('가상 외래',Text)>0,'Korean roundtrip');
  Check(UpdateDeptInfo(FileName,'TEST_A','가상 외래 수정','192.0.2.11','MOCK-PC',30),'same department update');
  Lines:=TStringList.Create;
  try Text:=ReadRaw(FileName);Lines.Text:=UTF8Decode(Copy(Text,4,MaxInt));Check(Lines.Count=1,'duplicate department avoided');
   Check(UpdateDeptInfo(FileName,'TEST_B','가상 병동','192.0.2.12','MOCK-PC',30),'multiple departments');
   Text:=ReadRaw(FileName);Lines.Text:=UTF8Decode(Copy(Text,4,MaxInt));Check(Lines.Count=2,'two rows');
  finally Lines.Free;end;
  Before:=ReadRaw(FileName);H:=CreateFile(PChar(FileName+'.lock'),GENERIC_READ or GENERIC_WRITE,0,nil,OPEN_ALWAYS,FILE_ATTRIBUTE_NORMAL,0);
  Check(H<>INVALID_HANDLE_VALUE,'exclusive lock acquired');
  try Check(not UpdateDeptInfo(FileName,'TEST_C','가상 부서','192.0.2.13','MOCK-PC',30),'concurrent lock rejected safely');finally CloseHandle(H);end;
  Check(ReadRaw(FileName)=Before,'locked file preserved');
  SaveUTF8(FileName,'OLD|가상 오래된 부서|192.0.2.14|MOCK-PC|'+FormatDateTime('yyyymmddhhnnss',Now-31)+#13#10);
  Check(UpdateDeptInfo(FileName,'TEST_NEW','가상 신규','192.0.2.15','MOCK-PC',30),'retention update');
  Text:=ReadRaw(FileName);Check(Pos('OLD|',Text)=0,'older than 30 days removed');
  Before:=ReadRaw(FileName);Check(not UpdateDeptInfo(FileName,'BAD|CODE','가상','192.0.2.10','MOCK-PC',30),'delimiter injection rejected');Check(ReadRaw(FileName)=Before,'invalid input preserves original');
  SaveUTF8(FileName,'broken|row'+#13#10);Before:=ReadRaw(FileName);
  Check(not UpdateDeptInfo(FileName,'TEST_A','가상','192.0.2.10','MOCK-PC',30),'malformed file rejected');Check(ReadRaw(FileName)=Before,'malformed original preserved');
  Check(not UpdateDeptInfo(FileName,'TEST_A','가상','192.0.2.10','MOCK-PC',0),'invalid retention rejected');
  WriteLn('TOTAL ',N,' PASS 0 FAIL');
 except WriteLn('FAIL unexpected exception');Halt(1);end;
end.
